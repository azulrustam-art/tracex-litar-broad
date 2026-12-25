import { describe, it, expect } from 'vitest';
import { classifyNet, buildPowerRailTree } from './rail-classifier';
import { buildBoardGraph, hypothesizeFaults, simulateRailFailure } from './fault-hypothesizer';
import type { PartIndexItem } from '../lib/panicMatcher';

const sampleParts: PartIndexItem[] = [
  {
    componentId: '820-02020:U7000',
    boardId: 'board-820-02020',
    boardModel: '820-02020',
    refDes: 'U7000',
    description: 'Charger / Buck Regulator',
    layer: 'TOP',
    x: 100,
    y: 100,
    nets: ['PPDCIN_G3H', 'PPBUS_G3H', 'GND'],
  },
  {
    componentId: '820-02020:C7050',
    boardId: 'board-820-02020',
    boardModel: '820-02020',
    refDes: 'C7050',
    description: 'PPBUS_G3H Filter Cap',
    layer: 'TOP',
    x: 120,
    y: 100,
    nets: ['PPBUS_G3H', 'GND'],
  },
  {
    componentId: '820-02020:L7030',
    boardId: 'board-820-02020',
    boardModel: '820-02020',
    refDes: 'L7030',
    description: 'Series Isolation Inductor',
    layer: 'TOP',
    x: 140,
    y: 100,
    nets: ['PPBUS_G3H', 'PP3V3_G3H'],
  },
  {
    componentId: '820-02020:U2700',
    boardId: 'board-820-02020',
    boardModel: '820-02020',
    refDes: 'U2700',
    description: 'Main PMIC',
    layer: 'TOP',
    x: 200,
    y: 100,
    nets: ['PP3V3_G3H', 'PP1V8_S2', 'PP0V9_SOC', 'GND'],
  },
  {
    componentId: '820-02020:U3100',
    boardId: 'board-820-02020',
    boardModel: '820-02020',
    refDes: 'U3100',
    description: 'USB-C Controller',
    layer: 'TOP',
    x: 250,
    y: 100,
    nets: ['PP3V3_G3H', 'PP20V_USBC_VBUS', 'I2C0_SCL', 'GND'],
  },
];

describe('rail-classifier', () => {
  it('classifies power, standby, secondary, bus, reset, and ground nets into boot phases', () => {
    expect(classifyNet('GND')).toEqual({ kind: 'ground', phase: null });
    expect(classifyNet('PPDCIN_G3H')).toEqual({ kind: 'input_power', phase: 1 });
    expect(classifyNet('PPBUS_G3H')).toEqual({ kind: 'main_bus', phase: 2 });
    expect(classifyNet('PP3V3_G3H')).toEqual({ kind: 'standby_rail', phase: 3 });
    expect(classifyNet('PP1V8_S2')).toEqual({ kind: 'secondary_rail', phase: 4 });
    expect(classifyNet('I2C0_SCL')).toEqual({ kind: 'control_bus', phase: 5 });
    expect(classifyNet('SYS_RST_L')).toEqual({ kind: 'reset_clock', phase: 5 });
  });

  it('builds a phase-ordered power rail tree from fallback parts', () => {
    const tree = buildPowerRailTree(null, sampleParts, '820-02020');
    expect(tree.map(g => g.phase)).toEqual([1, 2, 3, 4, 5]);
    expect(tree[1].nets.some(n => n.name === 'PPBUS_G3H')).toBe(true);
  });
});

describe('fault-hypothesizer', () => {
  const graph = buildBoardGraph(null, sampleParts, '820-02020');

  it('prioritizes GND-shunting caps and marks series inductors as split points on short', () => {
    const hyps = hypothesizeFaults(graph, [{ target: 'PPBUS_G3H', verdict: 'short' }]);
    expect(hyps[0].refDes).toBe('C7050');
    expect(hyps[0].faultKind).toBe('short_to_gnd');
    const split = hyps.find(h => h.refDes === 'L7030');
    expect(split?.isIsolationSplitPoint).toBe(true);
  });

  it('boosts multi-rail PMIC when multiple downstream rails fail and penalizes OK rail contradictions', () => {
    const hyps = hypothesizeFaults(graph, [
      { target: 'PP1V8_S2', verdict: 'open' },
      { target: 'PP0V9_SOC', verdict: 'abnormal' },
      { target: 'PP20V_USBC_VBUS', verdict: 'ok' },
    ]);
    expect(hyps[0].refDes).toBe('U2700');
    expect(hyps[0].explainedTargets).toEqual(['PP1V8_S2', 'PP0V9_SOC']);

    const withOk = hypothesizeFaults(graph, [
      { target: 'PP3V3_G3H', verdict: 'abnormal' },
      { target: 'PP20V_USBC_VBUS', verdict: 'ok' },
    ]);
    const u3100 = withOk.find(h => h.refDes === 'U3100');
    expect(u3100?.contradictedTargets).toContain('PP20V_USBC_VBUS');
  });

  it('simulates phase-by-phase cascade failure from PPBUS_G3H to downstream rails', () => {
    const cascade = simulateRailFailure(graph, 'PPBUS_G3H');
    expect(cascade[0]).toMatchObject({ phase: 2, rail: 'PPBUS_G3H', status: 'root_fault' });
    expect(cascade.some(s => s.rail === 'PP3V3_G3H' && s.status === 'collapsed')).toBe(true);
    expect(cascade.some(s => s.rail === 'PP1V8_S2' && s.status === 'collapsed')).toBe(true);
  });
});
