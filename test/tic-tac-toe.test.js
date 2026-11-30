const assert = require('node:assert/strict');
const test = require('node:test');
const {
  applyTicTacToeMove,
  chooseRobotMove,
  createTicTacToeGame,
  getTicTacToeWinner
} = require('../tic-tac-toe');

test('tic-tac-toe validates turns, rejects occupied cells, and detects a winner', () => {
  const game = createTicTacToeGame({ id: 'game', token: 'token', hostSocketId: 'host', hostName: 'Host', mode: 'online' });
  game.opponentSocketId = 'guest';
  game.status = 'active';

  assert.deepEqual(applyTicTacToeMove(game, 'guest', 0), { ok: false, reason: 'Teraz nie si na ťahu.' });
  assert.deepEqual(applyTicTacToeMove(game, 'host', 0), { ok: true });
  assert.deepEqual(applyTicTacToeMove(game, 'guest', 0), { ok: false, reason: 'Toto políčko nie je voľné.' });
  for (let column = 1; column < 5; column += 1) {
    applyTicTacToeMove(game, 'guest', 10 + column);
    applyTicTacToeMove(game, 'host', column);
  }

  assert.equal(game.status, 'finished');
  assert.equal(game.winner, 'X');
  assert.equal(game.board.length, 100);
});

test('tic-tac-toe detects a draw', () => {
  const board = Array.from({ length: 100 }, (_, index) => {
    const row = Math.floor(index / 10);
    const column = index % 10;
    return (row + 2 * column) % 5 < 2 ? 'X' : 'O';
  });
  assert.equal(getTicTacToeWinner(board), 'draw');
});

test('robot wins immediately or blocks an immediate player win', () => {
  const robotWinningBoard = Array(100).fill(null);
  const playerThreatBoard = Array(100).fill(null);
  for (let column = 0; column < 4; column += 1) {
    robotWinningBoard[column] = 'O';
    playerThreatBoard[10 + column] = 'X';
  }
  assert.equal(chooseRobotMove(robotWinningBoard), 4);
  assert.equal(chooseRobotMove(playerThreatBoard), 14);
});