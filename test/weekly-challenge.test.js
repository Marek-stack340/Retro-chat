const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  getChallengeDateKey,
  loadWeeklyChallengeStore,
  recordDailyVisit,
  saveWeeklyChallengeStore
} = require('../weekly-challenge-store');

test('weekly challenge counts one visit per Bratislava date and awards a gold cup every seven consecutive days', () => {
  const records = new Map();
  const firstVisit = recordDailyVisit(records, 'Marek', '2026-11-23');
  assert.equal(firstVisit.streakDays, 1);
  assert.equal(firstVisit.earnedGoldCup, false);

  const duplicateVisit = recordDailyVisit(records, 'Marek', '2026-11-23');
  assert.equal(duplicateVisit.countedToday, false);
  assert.equal(duplicateVisit.streakDays, 1);

  let result;
  for (const date of ['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']) {
    result = recordDailyVisit(records, 'Marek', date);
  }
  assert.equal(result.streakDays, 7);
  assert.equal(result.goldCups, 1);
  assert.equal(result.earnedGoldCup, true);

  result = recordDailyVisit(records, 'Marek', '2026-12-01');
  assert.equal(result.streakDays, 1);
  assert.equal(result.goldCups, 1);
});

test('weekly challenge records persist with private file permissions', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-weekly-challenge-'));
  const filePath = path.join(directory, 'challenge.json');

  try {
    const records = new Map();
    recordDailyVisit(records, 'Marek', '2026-11-23');
    saveWeeklyChallengeStore(filePath, records);

    const loaded = loadWeeklyChallengeStore(filePath);
    assert.equal(loaded.get('marek').streakDays, 1);
    assert.equal(fs.statSync(filePath).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('challenge date uses Europe/Bratislava rather than the host timezone', () => {
  assert.equal(getChallengeDateKey(new Date('2026-11-28T23:30:00.000Z')), '2026-11-29');
});