const BOARD_SIZE = 10;
const WIN_LENGTH = 5;

function createTicTacToeGame({ id, token, hostSocketId, hostName, mode, targetSocketId = null }) {
  return {
    id,
    token,
    hostSocketId,
    hostName,
    targetSocketId,
    opponentSocketId: mode === 'robot' ? 'robot' : null,
    opponentName: mode === 'robot' ? 'Robot' : null,
    mode,
    board: Array(BOARD_SIZE * BOARD_SIZE).fill(null),
    turn: 'X',
    status: mode === 'robot' ? 'active' : 'waiting',
    winner: null,
    createdAt: Date.now()
  };
}

function getTicTacToeWinner(board) {
  const directions = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let column = 0; column < BOARD_SIZE; column += 1) {
      const symbol = board[row * BOARD_SIZE + column];
      if (!symbol) continue;

      for (const [rowStep, columnStep] of directions) {
        const endRow = row + (WIN_LENGTH - 1) * rowStep;
        const endColumn = column + (WIN_LENGTH - 1) * columnStep;
        if (endRow < 0 || endRow >= BOARD_SIZE || endColumn < 0 || endColumn >= BOARD_SIZE) continue;

        let matches = true;
        for (let offset = 1; offset < WIN_LENGTH; offset += 1) {
          const index = (row + offset * rowStep) * BOARD_SIZE + column + offset * columnStep;
          if (board[index] !== symbol) {
            matches = false;
            break;
          }
        }
        if (matches) return symbol;
      }
    }
  }
  return board.every(Boolean) ? 'draw' : null;
}

function applyTicTacToeMove(game, playerSocketId, index) {
  if (!game || game.status !== 'active') return { ok: false, reason: 'Hra neprebieha.' };
  if (!Number.isInteger(index) || index < 0 || index >= game.board.length || game.board[index]) {
    return { ok: false, reason: 'Toto políčko nie je voľné.' };
  }

  const symbol = playerSocketId === game.hostSocketId
    ? 'X'
    : (playerSocketId === game.opponentSocketId ? 'O' : null);
  if (!symbol || symbol !== game.turn) return { ok: false, reason: 'Teraz nie si na ťahu.' };

  game.board[index] = symbol;
  game.winner = getTicTacToeWinner(game.board);
  if (game.winner) game.status = 'finished';
  else game.turn = symbol === 'X' ? 'O' : 'X';
  return { ok: true };
}

function chooseRobotMove(board) {
  const findImmediateMove = (symbol) => {
    for (let index = 0; index < board.length; index += 1) {
      if (board[index]) continue;
      board[index] = symbol;
      const wins = getTicTacToeWinner(board) === symbol;
      board[index] = null;
      if (wins) return index;
    }
    return -1;
  };

  const winningMove = findImmediateMove('O');
  if (winningMove >= 0) return winningMove;
  const blockingMove = findImmediateMove('X');
  if (blockingMove >= 0) return blockingMove;

  const center = Math.floor(BOARD_SIZE / 2);
  const centerIndex = center * BOARD_SIZE + center;
  if (!board.some(Boolean)) return centerIndex;

  let bestIndex = -1;
  let bestScore = -1;
  for (let index = 0; index < board.length; index += 1) {
    if (board[index]) continue;
    const row = Math.floor(index / BOARD_SIZE);
    const column = index % BOARD_SIZE;
    let score = 0;
    for (let rowOffset = -2; rowOffset <= 2; rowOffset += 1) {
      for (let columnOffset = -2; columnOffset <= 2; columnOffset += 1) {
        const neighborRow = row + rowOffset;
        const neighborColumn = column + columnOffset;
        if (neighborRow < 0 || neighborRow >= BOARD_SIZE || neighborColumn < 0 || neighborColumn >= BOARD_SIZE) continue;
        const neighbor = board[neighborRow * BOARD_SIZE + neighborColumn];
        if (neighbor) score += neighbor === 'O' ? 3 : 2;
      }
    }
    score -= Math.abs(center - row) + Math.abs(center - column);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  }
  return bestIndex;
}

module.exports = { applyTicTacToeMove, chooseRobotMove, createTicTacToeGame, getTicTacToeWinner };