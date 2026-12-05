const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const bcrypt = require('bcrypt');
const { io } = require('socket.io-client');
const { accountKey, saveAccountStore } = require('../account-store');

async function getFreePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.listen(0, '127.0.0.1', (error) => error ? reject(error) : resolve()));
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function postJson(baseUrl, route, payload) {
  const response = await fetch(`${baseUrl}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return { status: response.status, body: await response.json() };
}

function waitForSocketEvent(socket, eventName, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timed out waiting for ${eventName}`));
    }, 5000);
    const handler = (...args) => {
      if (!predicate(...args)) return;
      clearTimeout(timer);
      socket.off(eventName, handler);
      resolve(args);
    };
    socket.on(eventName, handler);
  });
}

test('chat account authentication protects moderator access and roles', { timeout: 30000 }, async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-auth-flow-'));
  const accountsFile = path.join(directory, 'accounts.json');
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const ownerPassword = 'owner-test-password';
  saveAccountStore(accountsFile, new Map([
    [accountKey('OwnerOne'), {
      username: 'OwnerOne',
      passwordHash: await bcrypt.hash(ownerPassword, 4),
      role: 'owner'
    }]
  ]));

  const serverProcess = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      CHAT_ACCOUNTS_FILE: accountsFile,
      CHAT_WEEKLY_CHALLENGE_FILE: path.join(directory, 'weekly-challenge.json'),
      GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
      GOOGLE_REDIRECT_URI: `${baseUrl}/auth/google/callback`
    },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let serverErrors = '';
  serverProcess.stderr.on('data', (chunk) => { serverErrors += chunk.toString(); });
  const sockets = [];

  t.after(async () => {
    sockets.forEach((socket) => socket.disconnect());
    serverProcess.kill('SIGTERM');
    await new Promise((resolve) => {
      if (serverProcess.exitCode !== null) return resolve();
      serverProcess.once('exit', resolve);
      setTimeout(resolve, 3000).unref();
    });
    fs.rmSync(directory, { recursive: true, force: true });
  });

  let ready = false;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/`);
      if (response.ok) {
        ready = true;
        break;
      }
    } catch (_) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  assert.equal(ready, true, `server did not start: ${serverErrors}`);

  const googleStartResponse = await fetch(`${baseUrl}/auth/google`, { redirect: 'manual' });
  assert.equal(googleStartResponse.status, 302);
  const googleAuthorizationUrl = new URL(googleStartResponse.headers.get('location'));
  assert.equal(googleAuthorizationUrl.origin, 'https://accounts.google.com');
  assert.equal(googleAuthorizationUrl.searchParams.get('client_id'), 'test-client-id.apps.googleusercontent.com');
  assert.equal(googleAuthorizationUrl.searchParams.get('redirect_uri'), `${baseUrl}/auth/google/callback`);
  assert.equal(googleAuthorizationUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.match(googleAuthorizationUrl.searchParams.get('code_challenge') || '', /^[A-Za-z0-9_-]{43}$/);
  assert.match(googleStartResponse.headers.get('set-cookie') || '', /HttpOnly/);

  const invalidGoogleCallback = await fetch(`${baseUrl}/auth/google/callback?state=wrong&code=test`, {
    headers: { Cookie: googleStartResponse.headers.get('set-cookie').split(';')[0] },
    redirect: 'manual'
  });
  assert.equal(invalidGoogleCallback.status, 303);
  assert.equal(invalidGoogleCallback.headers.get('location'), '/?google_auth_error=failed');

  const anonymousOwner = await postJson(baseUrl, '/api/enter', { username: 'OwnerOne', password: '' });
  assert.equal(anonymousOwner.status, 400);
  const wrongOwnerPassword = await postJson(baseUrl, '/api/enter', { username: 'OwnerOne', password: 'wrong-password' });
  assert.equal(wrongOwnerPassword.status, 400);

  const guestEntry = await postJson(baseUrl, '/api/enter', { username: 'mod', password: '' });
  assert.equal(guestEntry.status, 200);
  assert.equal(guestEntry.body.role, null);

  const guestSocket = io(baseUrl, { auth: { token: guestEntry.body.token }, transports: ['websocket'], reconnection: false });
  sockets.push(guestSocket);
  await waitForSocketEvent(guestSocket, 'connect');
  const guestChallengeState = waitForSocketEvent(guestSocket, 'weekly-challenge:state');
  const guestList = waitForSocketEvent(guestSocket, 'user-list', (users) => users.some((user) => user.username === 'mod'));
  guestSocket.emit('join', { username: 'mod', room: 'Spoločná' });
  const [guestUsers] = await guestList;
  const [challengeState] = await guestChallengeState;
  assert.equal(guestUsers.find((user) => user.username === 'mod').role, null);
  assert.equal(challengeState.streakDays, 1);
  assert.equal(challengeState.goldCups, 0);

  const avatarDataUrl = 'data:image/jpeg;base64,/9j/2Q==';
  const userListWithAvatar = waitForSocketEvent(guestSocket, 'user-list', (users) => (
    users.some((user) => user.username === 'mod' && user.avatarDataUrl === avatarDataUrl)
  ));
  const avatarUpdate = new Promise((resolve) => {
    guestSocket.emit('profile:avatar:update', { avatarDataUrl }, resolve);
  });
  assert.deepEqual(await avatarUpdate, { ok: true });
  const [usersWithAvatar] = await userListWithAvatar;
  assert.equal(usersWithAvatar.find((user) => user.username === 'mod').avatarDataUrl, avatarDataUrl);

  const invalidAvatarUpdate = new Promise((resolve) => {
    guestSocket.emit('profile:avatar:update', { avatarDataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }, resolve);
  });
  assert.deepEqual(await invalidAvatarUpdate, { ok: false });

  const guestRevoked = waitForSocketEvent(guestSocket, 'auth-required');
  const registeredMod = await postJson(baseUrl, '/api/enter', { username: 'mod', password: 'mod-test-password' });
  assert.equal(registeredMod.status, 200);
  assert.equal(registeredMod.body.role, 'user');
  assert.equal(JSON.parse(fs.readFileSync(accountsFile, 'utf8')).accounts.find((account) => account.username === 'mod').role, 'user');
  await guestRevoked;

  const ownerEntry = await postJson(baseUrl, '/api/enter', { username: 'OwnerOne', password: ownerPassword });
  assert.equal(ownerEntry.status, 200);
  assert.equal(ownerEntry.body.role, 'owner');
  const ownerSocket = io(baseUrl, { auth: { token: ownerEntry.body.token }, transports: ['websocket'], reconnection: false });
  sockets.push(ownerSocket);
  await waitForSocketEvent(ownerSocket, 'connect');
  const ownerList = waitForSocketEvent(ownerSocket, 'user-list', (users) => users.some((user) => user.username === 'OwnerOne'));
  ownerSocket.emit('join', { username: 'OwnerOne', room: 'Spoločná' });
  const [ownerUsers] = await ownerList;
  assert.equal(ownerUsers.find((user) => user.username === 'OwnerOne').role, 'owner');

  const viewerEntry = await postJson(baseUrl, '/api/enter', { username: 'viewer', password: '' });
  const viewerSocket = io(baseUrl, { auth: { token: viewerEntry.body.token }, transports: ['websocket'], reconnection: false });
  sockets.push(viewerSocket);
  await waitForSocketEvent(viewerSocket, 'connect');
  const quizWelcomeEvent = waitForSocketEvent(viewerSocket, 'receive-private-message', (message) => message.dailyQuizInvite === true);
  const viewerList = waitForSocketEvent(viewerSocket, 'user-list', (users) => users.some((user) => user.username === 'viewer'));
  viewerSocket.emit('join', { username: 'viewer', room: 'Spoločná' });
  await viewerList;
  const [quizWelcome] = await quizWelcomeEvent;
  assert.equal(quizWelcome.from, 'Chat');
  assert.equal(quizWelcome.to, 'viewer');
  assert.match(quizWelcome.text, /25 otázok/);
  assert.match(quizWelcome.text, /9:00/);

  const publicEmailMessage = 'Napíš mi na email@example.com alebo https://example.com a mailto:email@example.com';
  const publicMessageEvent = waitForSocketEvent(ownerSocket, 'receive-message', (message) => message.username === 'viewer');
  viewerSocket.emit('send-message', { text: publicEmailMessage, room: 'Spoločná' });
  const [publicMessage] = await publicMessageEvent;
  assert.equal(publicMessage.text, publicEmailMessage);

  const privateEmailMessage = 'Môj email je email@example.com';
  const privateMessageEvent = waitForSocketEvent(ownerSocket, 'receive-private-message', (message) => message.from === 'viewer');
  viewerSocket.emit('send-private-message', { to: ownerSocket.id, text: privateEmailMessage });
  const [privateMessage] = await privateMessageEvent;
  assert.equal(privateMessage.text, privateEmailMessage);

  const quizInviteEvent = waitForSocketEvent(viewerSocket, 'quiz:invite');
  ownerSocket.emit('quiz:create-invite', { description: '10 otázok zo všeobecných vedomostí.' });
  const [quizInvite] = await quizInviteEvent;
  assert.equal(quizInvite.host, 'OwnerOne');
  assert.equal(quizInvite.description, '10 otázok zo všeobecných vedomostí.');

  const wrongUnlock = waitForSocketEvent(ownerSocket, 'moderation-panel:unlock-result');
  ownerSocket.emit('moderation-panel:unlock', { password: 'wrong-password' });
  const wrongUnlockResult = (await wrongUnlock)[0];
  assert.equal(wrongUnlockResult.ok, false);
  assert.equal(wrongUnlockResult.message, 'Nesprávne heslo');

  const correctUnlock = waitForSocketEvent(ownerSocket, 'moderation-panel:unlock-result');
  ownerSocket.emit('moderation-panel:unlock', { password: ownerPassword });
  assert.equal((await correctUnlock)[0].ok, true);

  const promotionConfirmed = waitForSocketEvent(ownerSocket, 'system-message', (message) => message.includes('dostal rolu Moderátor'));
  ownerSocket.emit('moderation:assign-role', { target: 'mod', role: 'moderator' });
  await promotionConfirmed;
  assert.equal(JSON.parse(fs.readFileSync(accountsFile, 'utf8')).accounts.find((account) => account.username === 'mod').role, 'moderator');
  const moderatorLogin = await postJson(baseUrl, '/api/enter', { username: 'mod', password: 'mod-test-password' });
  assert.equal(moderatorLogin.body.role, 'moderator');

  const untrustedSocket = io(baseUrl, { transports: ['websocket'], reconnection: false });
  sockets.push(untrustedSocket);
  await waitForSocketEvent(untrustedSocket, 'connect');
  const authRequired = waitForSocketEvent(untrustedSocket, 'auth-required');
  untrustedSocket.emit('join', { username: 'administrator', room: 'Spoločná' });
  await authRequired;
});