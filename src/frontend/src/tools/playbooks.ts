/**
 * Clean-room original bench diagnostic playbooks for board-level repair.
 *
 * Each procedure uses `msg()` references so Bahasa Melayu and English switch
 * dynamically, and provides `railKeywords` so the UI can surface clickable
 * power/signal nets from whichever boardview is currently open.
 */
import type { BoardData } from '../parsers';
import type { MeasurementKind } from '../store/repair-log-store';
import { msg, type MessageRef } from '../i18n';

export interface PlaybookStep {
  id: string;
  title: MessageRef;
  instruction: MessageRef;
  measurementKind: MeasurementKind;
  typicalRange: string;
  railKeywords: readonly string[];
}

export interface DiagnosticPlaybook {
  id: string;
  title: MessageRef;
  summary: MessageRef;
  steps: readonly PlaybookStep[];
}

export const DIAGNOSTIC_PLAYBOOKS: readonly DiagnosticPlaybook[] = [
  {
    id: 'no-power-short',
    title: msg('playbook.noPower.title', 'No Power / Main Rail Short to GND'),
    summary: msg('playbook.noPower.summary', 'Systematic check from visual triage to main power rail diode mode and current draw.'),
    steps: [
      {
        id: 'visual-thermal',
        title: msg('playbook.noPower.s1.title', 'Visual & bench current check'),
        instruction: msg('playbook.noPower.s1.desc', 'Disconnect battery and peripherals. Inspect for burnt components or cracks, then apply safe bench DC supply and record idle current draw.'),
        measurementKind: 'current',
        typicalRange: '< 0.05 A idle',
        railKeywords: ['VBAT', 'VPH', 'BATT', 'PPBUS', 'MAIN'],
      },
      {
        id: 'main-rail-diode',
        title: msg('playbook.noPower.s2.title', 'Main battery / system rail diode check'),
        instruction: msg('playbook.noPower.s2.desc', 'With power removed, put multimeter in diode mode (red probe on GND, black on rail test pad or large capacitor) to confirm no dead short on main rail.'),
        measurementKind: 'diode',
        typicalRange: '0.30–0.55 V',
        railKeywords: ['PPBUS', 'VDD_MAIN', 'VPH_PWR', 'VBAT', 'B+'],
      },
      {
        id: 'primary-buck-coils',
        title: msg('playbook.noPower.s3.title', 'Secondary buck coil resistance'),
        instruction: msg('playbook.noPower.s3.desc', 'Probe around major PMIC inductors to spot shorted secondary rails (low-ohm CPU/GPU cores naturally read lower than 1.8 V or 3.3 V I/O rails).'),
        measurementKind: 'diode',
        typicalRange: '0.20–0.50 V (I/O)',
        railKeywords: ['PP3V3', 'PP1V8', '3V3', '1V8', 'S5', 'ALW'],
      },
      {
        id: 'usb-vbus-check',
        title: msg('playbook.noPower.s4.title', 'Input / charger rail continuity'),
        instruction: msg('playbook.noPower.s4.desc', 'Measure input voltage bus before and after the input protection MOSFET or current-sense resistor to confirm power reaches the charger IC.'),
        measurementKind: 'voltage',
        typicalRange: '5.0 / 9.0 / 20.0 V',
        railKeywords: ['VBUS', 'DCIN', 'PPDCIN', 'PP20V', 'PP5V'],
      },
      {
        id: 'short-injection',
        title: msg('playbook.noPower.s5.title', 'Low-voltage fault localization'),
        instruction: msg('playbook.noPower.s5.desc', 'Only if a dead short is confirmed (< 0.010 V diode), inject voltage below the rail rating with current limit and inspect heating using thermal camera or rosin.'),
        measurementKind: 'resistance',
        typicalRange: '< 2 Ω (short)',
        railKeywords: ['VDD_MAIN', 'PPBUS', 'VPH_PWR', 'VBAT'],
      },
    ],
  },
  {
    id: 'no-charge-usb',
    title: msg('playbook.noCharge.title', 'No Charging / USB-C Power Path'),
    summary: msg('playbook.noCharge.summary', 'Trace USB input, CC negotiation lines, protection switches, and battery charging output.'),
    steps: [
      {
        id: 'port-diode-sweep',
        title: msg('playbook.noCharge.s1.title', 'USB port pin diode sweep'),
        instruction: msg('playbook.noCharge.s1.desc', 'Check VBUS, CC1/CC2, and D+/D− lines in diode mode for open pads, bent pins, or ESD diode shorts near the connector.'),
        measurementKind: 'diode',
        typicalRange: '0.45–0.75 V (D+/CC)',
        railKeywords: ['VBUS', 'CC1', 'CC2', 'USB_D', 'DP', 'DM'],
      },
      {
        id: 'vbus-negotiation',
        title: msg('playbook.noCharge.s2.title', 'Adapter voltage & current meter'),
        instruction: msg('playbook.noCharge.s2.desc', 'Connect a known-good USB-C power meter. Confirm 5 V negotiation steps up cleanly when PD is supported and check for zero or pulsing current.'),
        measurementKind: 'voltage',
        typicalRange: '5.0 V → 9–20 V',
        railKeywords: ['VBUS', 'PP20V', 'PP5V', 'CC1', 'CC2'],
      },
      {
        id: 'charge-ic-input',
        title: msg('playbook.noCharge.s3.title', 'Charger IC input & enable rails'),
        instruction: msg('playbook.noCharge.s3.desc', 'Verify the charger IC receives valid input voltage, ground reference, and LDO/bias rails across surrounding decoupling capacitors.'),
        measurementKind: 'voltage',
        typicalRange: '1.8 / 3.3 / 5.0 V',
        railKeywords: ['CHG', 'CHGR', 'ACIN', 'ACOK', 'VBUS'],
      },
      {
        id: 'battery-connector',
        title: msg('playbook.noCharge.s4.title', 'Battery connector sense lines'),
        instruction: msg('playbook.noCharge.s4.desc', 'Inspect battery SWI/I2C/SMBus data lines and thermistor pin in diode mode. A faulted sense line can block charging even with healthy VBUS.'),
        measurementKind: 'diode',
        typicalRange: '0.35–0.65 V',
        railKeywords: ['BATT', 'VBAT', 'SMBUS', 'I2C', 'SWI', 'THERM'],
      },
    ],
  },
  {
    id: 'pmic-boot-loop',
    title: msg('playbook.pmic.title', 'PMIC Rail Collapse / Boot Loop'),
    summary: msg('playbook.pmic.summary', 'Isolate power-good sequencing drops, unstable buck rails, and watchdog reset loops.'),
    steps: [
      {
        id: 'always-on-rails',
        title: msg('playbook.pmic.s1.title', 'Always-on standby rails'),
        instruction: msg('playbook.pmic.s1.desc', 'Measure standby LDO and RTC rails before pressing power. Missing or fluctuating standby supply prevents the PMIC state machine from starting.'),
        measurementKind: 'voltage',
        typicalRange: '1.8 / 3.0 / 3.3 V',
        railKeywords: ['ALW', 'RTC', 'LDO', 'S5', 'AON', 'VRTC'],
      },
      {
        id: 'pmic-enable-reset',
        title: msg('playbook.pmic.s2.title', 'Power button & reset signal'),
        instruction: msg('playbook.pmic.s2.desc', 'Observe the power-key trigger and system reset line while pressing power to verify a clean state transition rather than stuck-low hold.'),
        measurementKind: 'voltage',
        typicalRange: '0 V ↔ 1.8 / 3.3 V',
        railKeywords: ['PWR', 'RST', 'RESET', 'EN', 'ONOFF', 'HOLD'],
      },
      {
        id: 'boot-rail-spike',
        title: msg('playbook.pmic.s3.title', 'Current profile during boot loop'),
        instruction: msg('playbook.pmic.s3.desc', 'Watch the DC power supply current pattern on trigger. Repeated spike-then-drop cycles point toward an overloaded secondary rail or missing power-good.'),
        measurementKind: 'current',
        typicalRange: 'Steady climb, no drop',
        railKeywords: ['VDD', 'VCORE', 'CPU', 'SOC', 'MEM', 'BUCK'],
      },
      {
        id: 'i2c-bus-integrity',
        title: msg('playbook.pmic.s4.title', 'Control bus pull-ups (I2C)'),
        instruction: msg('playbook.pmic.s4.desc', 'Verify diode readings match on paired SCL/SDA lines. A pulled-down peripheral IC can freeze boot sequencing without shorting a power rail.'),
        measurementKind: 'diode',
        typicalRange: 'Matched SCL ≈ SDA',
        railKeywords: ['I2C', 'SCL', 'SDA', 'PMIC', 'SMBUS'],
      },
    ],
  },
  {
    id: 'liquid-damage',
    title: msg('playbook.liquid.title', 'Liquid Damage & Corrosion Triage'),
    summary: msg('playbook.liquid.summary', 'Safe initial inspection, corrosion hotspot mapping, and post-cleaning verification before powering on.'),
    steps: [
      {
        id: 'unpowered-inspection',
        title: msg('playbook.liquid.s1.title', 'Unpowered shield & connector check'),
        instruction: msg('playbook.liquid.s1.desc', 'Keep power disconnected. Open removable shields and inspect battery, display, USB, and camera FPC connectors for oxidation or green residue.'),
        measurementKind: 'diode',
        typicalRange: 'No green bridge / pin lift',
        railKeywords: ['BATT', 'LCD', 'DISP', 'USB', 'CAM'],
      },
      {
        id: 'high-voltage-corroded',
        title: msg('playbook.liquid.s2.title', 'Check high-voltage rail pads first'),
        instruction: msg('playbook.liquid.s2.desc', 'Electrolysis attacks the highest-voltage rails fastest (backlight, main battery bus, display boost). Probe nearby resistors and test points for open corrosion.'),
        measurementKind: 'resistance',
        typicalRange: 'Match schematic Ω',
        railKeywords: ['BL', 'BACKLIGHT', 'PPBUS', 'VPH', 'LCM', 'AVDD'],
      },
      {
        id: 'probe-via-continuity',
        title: msg('playbook.liquid.s3.title', 'Verify suspect vias and capacitor ends'),
        instruction: msg('playbook.liquid.s3.desc', 'Lightly inspect discolored pads and vias under the microscope. Confirm continuity between both sides of suspect components before reflowing or replacing.'),
        measurementKind: 'diode',
        typicalRange: 'No unexpected OL',
        railKeywords: ['PP3V3', 'PP1V8', 'VDD', 'GND'],
      },
      {
        id: 'safe-first-power',
        title: msg('playbook.liquid.s4.title', 'Current-limited post-clean power test'),
        instruction: msg('playbook.liquid.s4.desc', 'After cleaning and full drying, power up through a current-limited bench supply with only essential parts attached and log initial standby draw.'),
        measurementKind: 'current',
        typicalRange: '< 0.05 A standby',
        railKeywords: ['VBAT', 'PPBUS', 'VPH', 'MAIN'],
      },
    ],
  },
];

/**
 * Find up to `limit` real net names on the active board matching any of the
 * step's power/signal keywords. Prefers shorter, cleaner rail names so the
 * most useful test points appear first.
 */
export function findMatchingNets(
  board: BoardData | null,
  keywords: readonly string[],
  limit = 6,
): string[] {
  if (!board || keywords.length === 0 || limit <= 0) return [];
  const upperKeywords = keywords.map(k => k.toUpperCase());
  const matches: string[] = [];
  for (const name of board.nets.keys()) {
    if (!name) continue;
    const upper = name.toUpperCase();
    if (upper === 'GND' || upper === 'AGND' || upper === 'DGND') continue;
    if (upperKeywords.some(kw => upper.includes(kw))) {
      matches.push(name);
    }
  }
  matches.sort((a, b) => a.length - b.length || a.localeCompare(b));
  return matches.slice(0, limit);
}
