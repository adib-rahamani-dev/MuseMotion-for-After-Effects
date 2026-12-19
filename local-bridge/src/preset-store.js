'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_PRESETS = 100;

const DEFAULT_STARTER_PRESETS = [
  {
    id: 'preset_cinematic_glow',
    name: 'گلو سینمایی تیتر',
    category: 'effects',
    description: 'افزودن Glow ملایم و سینمایی روی لایه انتخاب‌شده',
    builtin: true,
    steps: [
      { tool: 'apply_glow', arguments: { threshold: 62, radius: 48, intensity: 0.9 } }
    ]
  },
  {
    id: 'preset_punchy_pop',
    name: 'ورودی پانچی لوگو',
    category: 'motion',
    description: 'انیمیشن ورود Pop همراه با Easy Ease روی لایه انتخاب‌شده',
    builtin: true,
    steps: [
      { tool: 'apply_animation_preset', arguments: { preset: 'pop' } }
    ]
  },
  {
    id: 'preset_fa_clean_type',
    name: 'تایپوگرافی تمیز فارسی',
    category: 'type',
    description: 'تنظیم فونت Vazirmatn-Bold با اندازه خوانا روی لایه‌های متنی انتخاب‌شده',
    builtin: true,
    steps: [
      { tool: 'set_font', arguments: { scope: 'selected_layers', font: 'Vazirmatn-Bold', dryRun: false } }
    ]
  },
  {
    id: 'preset_soft_drop_shadow',
    name: 'سایه نرم مدرن',
    category: 'effects',
    description: 'اعمال Drop Shadow ظریف و حرفه‌ای برای عمق‌دهی به متن یا لوگو',
    builtin: true,
    steps: [
      { tool: 'apply_drop_shadow', arguments: { opacity: 42, softness: 28, distance: 10 } }
    ]
  }
];

class PresetStore {
  constructor({ filePath = null } = {}) {
    this.filePath = filePath || path.join(os.homedir(), '.musemotion', 'presets.json');
    this.presets = [];
    this._load();
  }

  _load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (Array.isArray(raw)) {
          this.presets = raw.slice(0, MAX_PRESETS);
          return;
        }
      }
    } catch (_e) {}
    this.presets = DEFAULT_STARTER_PRESETS.map((p) => ({ ...p, steps: p.steps.map((s) => ({ ...s })) }));
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.presets, null, 2), { encoding: 'utf8', mode: 0o600 });
    } catch (_e) {}
  }

  list(category = null) {
    if (!category) return this.presets.map((p) => ({ ...p }));
    const cat = String(category).toLowerCase();
    return this.presets.filter((p) => String(p.category || '').toLowerCase() === cat).map((p) => ({ ...p }));
  }

  get(id) {
    const found = this.presets.find((p) => p.id === id);
    return found ? { ...found } : null;
  }

  add({ name, category = 'custom', description = '', steps = [] } = {}) {
    const cleanName = String(name || '').trim().slice(0, 80);
    if (!cleanName) return { ok: false, code: 'INVALID_NAME', message: 'نام پریست الزامی است.' };
    if (!Array.isArray(steps) || steps.length === 0) {
      return { ok: false, code: 'INVALID_STEPS', message: 'حداقل یک مرحله/ابزار لازم است.' };
    }
    if (this.presets.length >= MAX_PRESETS) {
      return { ok: false, code: 'LIMIT_REACHED', message: 'حداکثر ۱۰۰ پریست قابل نگهداری است.' };
    }
    const cleanSteps = steps.slice(0, 12).map((s) => ({
      tool: String((s && s.tool) || '').trim().slice(0, 80),
      arguments: (s && s.arguments && typeof s.arguments === 'object') ? s.arguments : {}
    })).filter((s) => s.tool);
    if (cleanSteps.length === 0) {
      return { ok: false, code: 'INVALID_STEPS', message: 'مراحل معتبر نیستند.' };
    }

    const record = {
      id: 'preset_' + crypto.randomBytes(5).toString('hex'),
      name: cleanName,
      category: String(category || 'custom').slice(0, 24),
      description: String(description || '').trim().slice(0, 240),
      builtin: false,
      createdAt: new Date().toISOString(),
      steps: cleanSteps
    };
    this.presets.unshift(record);
    this._save();
    return { ok: true, preset: { ...record } };
  }

  remove(id) {
    const idx = this.presets.findIndex((p) => p.id === id);
    if (idx === -1) return { ok: false, code: 'NOT_FOUND', message: 'پریست پیدا نشد.' };
    if (this.presets[idx].builtin) {
      return { ok: false, code: 'CANNOT_DELETE_BUILTIN', message: 'پریست پیش‌فرض قابل حذف نیست.' };
    }
    const removed = this.presets.splice(idx, 1)[0];
    this._save();
    return { ok: true, removedId: removed.id };
  }
}

module.exports = { PresetStore, DEFAULT_STARTER_PRESETS };
