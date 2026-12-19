import { labDay } from './lab-access.service';
import { DEFAULT_SETTINGS, toSettings } from './lab-settings.service';

describe('limits', () => {
  it('starts the day at midnight in Kazakhstan', () => {
    expect(labDay(new Date('2026-12-19T18:59:00Z')).toISOString()).toBe(
      '2026-12-19T00:00:00.000Z',
    );
    expect(labDay(new Date('2026-12-19T19:00:00Z')).toISOString()).toBe(
      '2026-12-20T00:00:00.000Z',
    );
  });

  it('fills in what the saved settings lack', () => {
    expect(toSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    const saved = toSettings({
      free: { aiPerDay: 0, fileMb: 900 },
      proPrice: 9900,
    });
    expect(saved.free.aiPerDay).toBe(0);
    expect(saved.free.fileMb).toBe(40);
    expect(saved.pro).toEqual(DEFAULT_SETTINGS.pro);
    expect(saved.proPrice).toBe(9900);
  });
});
