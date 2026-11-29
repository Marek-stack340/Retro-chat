const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const usernamePattern = /^[\p{L}0-9_]{3,20}$/u;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timeZone = 'Europe/Bratislava';

function accountKey(username) {
  return String(username || '').trim().toLocaleLowerCase('en-US');
}

function getChallengeDateKey(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function validateRecord(record) {
  if (!record || typeof record.username !== 'string' || !usernamePattern.test(record.username)) {
    throw new Error('Úložisko týždennej výzvy obsahuje neplatný nick.');
  }
  if (!Number.isInteger(record.streakDays) || record.streakDays < 0
    || !Number.isInteger(record.goldCups) || record.goldCups < 0
    || (record.lastVisitDate !== null && !datePattern.test(record.lastVisitDate))) {
    throw new Error(`Úložisko týždennej výzvy obsahuje neplatný záznam pre ${record.username}.`);
  }
}

function loadWeeklyChallengeStore(filePath) {
  let contents;
  try {
    contents = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return new Map();
    throw error;
  }

  let data;
  try {
    data = JSON.parse(contents);
  } catch (error) {
    throw new Error(`Nepodarilo sa načítať JSON týždennej výzvy: ${error.message}`);
  }
  if (!data || data.version !== 1 || !Array.isArray(data.users)) {
    throw new Error('Úložisko týždennej výzvy musí obsahovať version: 1 a pole users.');
  }

  const records = new Map();
  data.users.forEach((record) => {
    validateRecord(record);
    const key = accountKey(record.username);
    if (records.has(key)) throw new Error(`Nick ${record.username} je v úložisku výzvy duplicitný.`);
    records.set(key, { ...record });
  });
  return records;
}

function saveWeeklyChallengeStore(filePath, records) {
  const directory = path.dirname(filePath);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const users = Array.from(records.values(), (record) => {
    validateRecord(record);
    return { ...record };
  });
  const contents = `${JSON.stringify({ version: 1, users }, null, 2)}\n`;
  const temporaryPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;

  try {
    fs.writeFileSync(temporaryPath, contents, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    fs.renameSync(temporaryPath, filePath);
    fs.chmodSync(filePath, 0o600);
  } catch (error) {
    try {
      fs.unlinkSync(temporaryPath);
    } catch (_) {
      // The temporary file may already have been renamed.
    }
    throw error;
  }
}

function previousDateKey(dateKey) {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function recordDailyVisit(records, username, dateKey = getChallengeDateKey()) {
  const safeUsername = String(username || '').trim();
  if (!usernamePattern.test(safeUsername)) throw new Error('Nick používateľa nie je platný.');
  if (!datePattern.test(dateKey)) throw new Error('Dátum návštevy nie je platný.');

  const key = accountKey(safeUsername);
  const previous = records.get(key);
  if (previous && previous.lastVisitDate === dateKey) {
    return { ...previous, countedToday: false, earnedGoldCup: false };
  }

  const streakDays = previous && previous.lastVisitDate === previousDateKey(dateKey)
    ? previous.streakDays + 1
    : 1;
  const earnedGoldCup = streakDays > 0 && streakDays % 7 === 0;
  const record = {
    username: previous ? previous.username : safeUsername,
    streakDays,
    lastVisitDate: dateKey,
    goldCups: (previous ? previous.goldCups : 0) + (earnedGoldCup ? 1 : 0)
  };
  records.set(key, record);
  return { ...record, countedToday: true, earnedGoldCup };
}

module.exports = { getChallengeDateKey, loadWeeklyChallengeStore, recordDailyVisit, saveWeeklyChallengeStore };