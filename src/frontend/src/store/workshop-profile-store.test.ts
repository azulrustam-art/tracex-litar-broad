import { describe, it, expect, beforeEach } from 'vitest';
import {
  workshopProfileStore,
  formatWorkshopPromptContext,
  adaptPlaybookStepTip,
} from './workshop-profile-store';

describe('workshop-profile-store', () => {
  beforeEach(() => workshopProfileStore.resetForTests());

  it('persists skill level and equipment toggles', () => {
    workshopProfileStore.update({ shopName: 'Kedai Mikro KL', skillLevel: 'apprentice' });
    workshopProfileStore.toggleEquipment('thermalCamera');
    const p = workshopProfileStore.get();
    expect(p.shopName).toBe('Kedai Mikro KL');
    expect(p.skillLevel).toBe('apprentice');
    expect(p.equipment.thermalCamera).toBe(true);
  });

  it('formats AI prompt context honoring missing equipment and skill level', () => {
    workshopProfileStore.update({ skillLevel: 'apprentice' });
    const ctx = formatWorkshopPromptContext(workshopProfileStore.get());
    expect(ctx).toContain('Apprentice');
    expect(ctx).toContain('Missing tools');
    expect(ctx).toContain('Thermal Camera');
  });

  it('returns adaptive playbook tips based on missing gear and skill level', () => {
    workshopProfileStore.update({ skillLevel: 'apprentice' });
    const p = workshopProfileStore.get();
    expect(adaptPlaybookStepTip('short-injection', p).some(t => t.key === 'profile.tip.noThermal')).toBe(true);
    expect(adaptPlaybookStepTip('main-rail-diode', p).some(t => t.key === 'profile.tip.diodePolarity')).toBe(true);
    expect(adaptPlaybookStepTip('pmic-enable-reset', p).some(t => t.key === 'profile.tip.noScope')).toBe(true);
  });
});
