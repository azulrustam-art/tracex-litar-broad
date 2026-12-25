/**
 * Workshop Bench Profile section inside Settings ▸ System.
 * Adapts Diagnostic Playbooks and AI Assistant prompts to the technician's
 * skill level and owned bench equipment.
 */
import { useT } from '../../i18n/react';
import {
  workshopProfileStore,
  useWorkshopProfile,
  type SkillLevel,
  type WorkshopEquipment,
} from '../../store/workshop-profile-store';

const SKILL_LEVELS: SkillLevel[] = ['apprentice', 'intermediate', 'senior'];
const EQUIPMENT_KEYS: (keyof WorkshopEquipment)[] = [
  'multimeter',
  'dcPowerSupply',
  'usbMicroscope',
  'hotAirStation',
  'thermalCamera',
  'oscilloscope',
  'usbPowerMeter',
  'rosinFreezer',
];

export function WorkshopProfileSection() {
  const t = useT();
  const profile = useWorkshopProfile();

  const skillLabel = (s: SkillLevel): string => {
    switch (s) {
      case 'apprentice': return t('profile.skill.apprentice', 'Apprentice');
      case 'intermediate': return t('profile.skill.intermediate', 'Intermediate');
      case 'senior': return t('profile.skill.senior', 'Senior');
    }
  };

  const equipLabel = (k: keyof WorkshopEquipment): string => {
    switch (k) {
      case 'multimeter': return t('profile.equip.multimeter', 'Multimeter');
      case 'dcPowerSupply': return t('profile.equip.dcPowerSupply', 'DC Power Supply');
      case 'usbMicroscope': return t('profile.equip.usbMicroscope', 'USB Microscope');
      case 'hotAirStation': return t('profile.equip.hotAirStation', 'Hot Air Station');
      case 'thermalCamera': return t('profile.equip.thermalCamera', 'Thermal Camera');
      case 'oscilloscope': return t('profile.equip.oscilloscope', 'Oscilloscope');
      case 'usbPowerMeter': return t('profile.equip.usbPowerMeter', 'USB-C Power Meter');
      case 'rosinFreezer': return t('profile.equip.rosinFreezer', 'Rosin / Freeze Spray');
    }
  };

  return (
    <div className="workshop-profile-card" data-testid="workshop-profile-section">
      <h3 className="workshop-profile-title">{t('profile.title', 'Workshop Bench Profile')}</h3>
      <p className="settings-hint">
        {t('profile.desc', 'Diagnostic Playbooks and the AI Assistant adapt steps based on your experience level and available bench tools.')}
      </p>

      <label className="workshop-field">
        <span>{t('profile.shopName', 'Shop / bench name')}</span>
        <input
          type="text"
          data-testid="profile-shop-name"
          value={profile.shopName}
          placeholder={t('profile.shopPlaceholder', 'e.g. TraceX Microsoldering Lab')}
          onChange={e => workshopProfileStore.update({ shopName: e.target.value })}
          onKeyDown={e => e.stopPropagation()}
        />
      </label>

      <div className="workshop-field">
        <span>{t('profile.skill.label', 'Technician experience')}</span>
        <div className="workshop-skill-pills" role="group">
          {SKILL_LEVELS.map(lvl => (
            <button
              key={lvl}
              type="button"
              data-testid={`profile-skill-${lvl}`}
              className={`repairlog-pill${profile.skillLevel === lvl ? ' is-active' : ''}`}
              onClick={() => workshopProfileStore.update({ skillLevel: lvl })}
            >
              {skillLabel(lvl)}
            </button>
          ))}
        </div>
      </div>

      <div className="workshop-field">
        <span>{t('profile.equip.label', 'Available bench equipment')}</span>
        <div className="workshop-equip-grid">
          {EQUIPMENT_KEYS.map(key => (
            <label key={key} className="workshop-equip-item">
              <input
                type="checkbox"
                data-testid={`profile-equip-${key}`}
                checked={profile.equipment[key]}
                onChange={() => workshopProfileStore.toggleEquipment(key)}
              />
              <span>{equipLabel(key)}</span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
