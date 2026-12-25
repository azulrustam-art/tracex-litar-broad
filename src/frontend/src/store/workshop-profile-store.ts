/**
 * Workshop Bench Profile store (`localStorage` key `tracex-workshop-profile-v1`).
 * Tracks technician skill level and available bench equipment so Diagnostic
 * Playbooks and the AI Assistant adapt guidance to what the shop actually owns.
 */
import { useSyncExternalStore } from 'react';
import { msg, type MessageRef } from '../i18n';

export type SkillLevel = 'apprentice' | 'intermediate' | 'senior';

export interface WorkshopEquipment {
  multimeter: boolean;
  dcPowerSupply: boolean;
  usbMicroscope: boolean;
  hotAirStation: boolean;
  thermalCamera: boolean;
  oscilloscope: boolean;
  usbPowerMeter: boolean;
  rosinFreezer: boolean;
}

export interface WorkshopProfile {
  shopName: string;
  skillLevel: SkillLevel;
  equipment: WorkshopEquipment;
}

const STORAGE_KEY = 'tracex-workshop-profile-v1';

export const DEFAULT_PROFILE: WorkshopProfile = {
  shopName: '',
  skillLevel: 'intermediate',
  equipment: {
    multimeter: true,
    dcPowerSupply: true,
    usbMicroscope: true,
    hotAirStation: true,
    thermalCamera: false,
    oscilloscope: false,
    usbPowerMeter: true,
    rosinFreezer: true,
  },
};

function loadProfile(): WorkshopProfile {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_PROFILE, equipment: { ...DEFAULT_PROFILE.equipment } };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROFILE, equipment: { ...DEFAULT_PROFILE.equipment } };
    const parsed = JSON.parse(raw) as Partial<WorkshopProfile>;
    const skill: SkillLevel =
      parsed.skillLevel === 'apprentice' || parsed.skillLevel === 'intermediate' || parsed.skillLevel === 'senior'
        ? parsed.skillLevel
        : 'intermediate';
    return {
      shopName: typeof parsed.shopName === 'string' ? parsed.shopName : '',
      skillLevel: skill,
      equipment: { ...DEFAULT_PROFILE.equipment, ...(parsed.equipment ?? {}) },
    };
  } catch {
    return { ...DEFAULT_PROFILE, equipment: { ...DEFAULT_PROFILE.equipment } };
  }
}

function saveProfile(profile: WorkshopProfile): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    /* private mode / quota */
  }
}

class WorkshopProfileStore {
  private snap: WorkshopProfile = loadProfile();
  private listeners = new Set<() => void>();

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  };

  get = (): WorkshopProfile => this.snap;

  update(patch: Partial<Pick<WorkshopProfile, 'shopName' | 'skillLevel'>>): void {
    this.snap = { ...this.snap, ...patch };
    saveProfile(this.snap);
    this.listeners.forEach(fn => fn());
  }

  toggleEquipment(key: keyof WorkshopEquipment): void {
    this.snap = {
      ...this.snap,
      equipment: { ...this.snap.equipment, [key]: !this.snap.equipment[key] },
    };
    saveProfile(this.snap);
    this.listeners.forEach(fn => fn());
  }

  resetForTests(): void {
    this.snap = { ...DEFAULT_PROFILE, equipment: { ...DEFAULT_PROFILE.equipment } };
    saveProfile(this.snap);
    this.listeners.forEach(fn => fn());
  }
}

export const workshopProfileStore = new WorkshopProfileStore();

export function useWorkshopProfile(): WorkshopProfile {
  return useSyncExternalStore(workshopProfileStore.subscribe, workshopProfileStore.get);
}

const EQUIP_NAMES: Record<keyof WorkshopEquipment, string> = {
  multimeter: 'Multimeter',
  dcPowerSupply: 'Bench DC Power Supply',
  usbMicroscope: 'USB Microscope',
  hotAirStation: 'Hot Air Station',
  thermalCamera: 'Thermal Camera',
  oscilloscope: 'Oscilloscope',
  usbPowerMeter: 'USB-C Power Meter',
  rosinFreezer: 'Rosin / Freeze Spray',
};

/** Compact plain-English context appended to the AI Assistant system prompt. */
export function formatWorkshopPromptContext(profile: WorkshopProfile): string {
  const owned: string[] = [];
  const missing: string[] = [];
  for (const key of Object.keys(EQUIP_NAMES) as (keyof WorkshopEquipment)[]) {
    if (profile.equipment[key]) owned.push(EQUIP_NAMES[key]);
    else missing.push(EQUIP_NAMES[key]);
  }
  const shop = profile.shopName.trim() ? `Shop: ${profile.shopName.trim()}. ` : '';
  const levelHint =
    profile.skillLevel === 'apprentice'
      ? 'Technician level: Apprentice (explain probe polarity, GND reference, and safety limits step by step).'
      : profile.skillLevel === 'senior'
        ? 'Technician level: Senior (keep guidance concise, technical, and direct).'
        : 'Technician level: Intermediate (balance precision with practical bench checks).';
  const tools = `Available tools: ${owned.length ? owned.join(', ') : 'Basic hand tools'}. Missing tools (do not assume available): ${missing.length ? missing.join(', ') : 'none'}.`;
  return `${shop}${levelHint} ${tools}`.slice(0, 760);
}

/** Return tailored bench tips for a playbook step based on skill & owned gear. */
export function adaptPlaybookStepTip(stepId: string, profile: WorkshopProfile): MessageRef[] {
  const tips: MessageRef[] = [];
  if (profile.skillLevel === 'apprentice' && (stepId === 'main-rail-diode' || stepId === 'port-diode-sweep')) {
    tips.push(msg('profile.tip.diodePolarity', 'Apprentice tip: Unplug power first. In diode mode, place the RED probe on GND and the BLACK probe on the test point.'));
  }
  if (stepId === 'short-injection' && !profile.equipment.thermalCamera) {
    tips.push(msg('profile.tip.noThermal', 'No thermal camera configured: apply thin rosin smoke or IPA over suspect caps/ICs to spot the hottest point.'));
  }
  if (stepId === 'vbus-negotiation' && !profile.equipment.usbPowerMeter) {
    tips.push(msg('profile.tip.noUsbMeter', 'No USB-C power meter configured: probe VBUS carefully at an accessible test pad and monitor bench DC current if available.'));
  }
  if ((stepId === 'pmic-enable-reset' || stepId === 'i2c-bus-integrity') && !profile.equipment.oscilloscope) {
    tips.push(msg('profile.tip.noScope', 'No oscilloscope configured: use multimeter diode mode first, then watch DC voltage dips/stability on power press.'));
  }
  if (stepId === 'probe-via-continuity' && !profile.equipment.usbMicroscope) {
    tips.push(msg('profile.tip.noScopeMicro', 'No USB microscope configured: use strong angled bench light and a loupe to inspect corroded pads before probing.'));
  }
  return tips;
}
