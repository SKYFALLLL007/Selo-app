export type CheckerColor = 'light' | 'dark';

export interface CheckerPiece {
  color: CheckerColor;
  isKing: boolean;
}

export type CheckersBoard = (CheckerPiece | null)[][];

export interface CheckersMove {
  from: [number, number];
  to: [number, number];
  captured: [number, number] | null;
}

export interface CheckersGameState {
  board: CheckersBoard;
  turn: CheckerColor;
  mustContinueFrom: [number, number] | null;
  moveCount: number;
  lastMove: { from: [number, number]; to: [number, number]; captured: boolean } | null;
  capturedByLight: number;
  capturedByDark: number;
  winner: CheckerColor | null;
  winReason: 'no-pieces' | 'no-moves' | 'resign' | null;
}

export function isDarkSquare(r: number, c: number): boolean {
  return (r + c) % 2 === 1;
}

export function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

export function createInitialCheckersState(): CheckersGameState {
  const board: CheckersBoard = Array.from({ length: 8 }, () => Array<CheckerPiece | null>(8).fill(null));
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (!isDarkSquare(r, c)) continue;
      if (r < 3) {
        board[r][c] = { color: 'dark', isKing: false };
      } else if (r > 4) {
        board[r][c] = { color: 'light', isKing: false };
      }
    }
  }
  return {
    board,
    turn: 'light',
    mustContinueFrom: null,
    moveCount: 0,
    lastMove: null,
    capturedByLight: 0,
    capturedByDark: 0,
    winner: null,
    winReason: null,
  };
}

function cloneBoard(board: CheckersBoard): CheckersBoard {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

const ALL_DIAGS: Array<[number, number]> = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

export function getCaptureMovesForPiece(
  board: CheckersBoard,
  r: number,
  c: number
): CheckersMove[] {
  const piece = board[r]?.[c];
  if (!piece) return [];

  const moves: CheckersMove[] = [];
  const enemy: CheckerColor = piece.color === 'light' ? 'dark' : 'light';

  if (!piece.isKing) {
    for (const [dr, dc] of ALL_DIAGS) {
      const mr = r + dr;
      const mc = c + dc;
      const lr = r + 2 * dr;
      const lc = c + 2 * dc;
      if (!inBounds(lr, lc)) continue;
      const mid = board[mr][mc];
      if (mid && mid.color === enemy && board[lr][lc] === null) {
        moves.push({ from: [r, c], to: [lr, lc], captured: [mr, mc] });
      }
    }
    return moves;
  }

  // Flying king (Dama) capture in any diagonal direction
  for (const [dr, dc] of ALL_DIAGS) {
    let cr = r + dr;
    let cc = c + dc;
    let enemyPos: [number, number] | null = null;

    while (inBounds(cr, cc)) {
      const cell = board[cr][cc];
      if (!enemyPos) {
        if (cell === null) {
          cr += dr;
          cc += dc;
          continue;
        }
        if (cell.color === piece.color) {
          break; // blocked by own piece
        }
        enemyPos = [cr, cc];
        cr += dr;
        cc += dc;
        continue;
      } else {
        if (cell !== null) {
          break; // blocked after enemy piece
        }
        moves.push({ from: [r, c], to: [cr, cc], captured: enemyPos });
        cr += dr;
        cc += dc;
      }
    }
  }

  return moves;
}

export function getSimpleMovesForPiece(
  board: CheckersBoard,
  r: number,
  c: number
): CheckersMove[] {
  const piece = board[r]?.[c];
  if (!piece) return [];

  const moves: CheckersMove[] = [];

  if (!piece.isKing) {
    const forwardDir = piece.color === 'light' ? -1 : 1;
    for (const dc of [-1, 1]) {
      const nr = r + forwardDir;
      const nc = c + dc;
      if (inBounds(nr, nc) && board[nr][nc] === null) {
        moves.push({ from: [r, c], to: [nr, nc], captured: null });
      }
    }
    return moves;
  }

  // Flying king simple diagonal slide
  for (const [dr, dc] of ALL_DIAGS) {
    let nr = r + dr;
    let nc = c + dc;
    while (inBounds(nr, nc) && board[nr][nc] === null) {
      moves.push({ from: [r, c], to: [nr, nc], captured: null });
      nr += dr;
      nc += dc;
    }
  }

  return moves;
}

export function getLegalMovesForState(state: CheckersGameState): CheckersMove[] {
  if (state.winner) return [];

  if (state.mustContinueFrom) {
    const [mr, mc] = state.mustContinueFrom;
    const piece = state.board[mr]?.[mc];
    if (!piece || piece.color !== state.turn) return [];
    return getCaptureMovesForPiece(state.board, mr, mc);
  }

  const allCaptures: CheckersMove[] = [];
  const allSimple: CheckersMove[] = [];

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = state.board[r][c];
      if (!p || p.color !== state.turn) continue;
      const caps = getCaptureMovesForPiece(state.board, r, c);
      if (caps.length > 0) {
        allCaptures.push(...caps);
      } else if (allCaptures.length === 0) {
        allSimple.push(...getSimpleMovesForPiece(state.board, r, c));
      }
    }
  }

  return allCaptures.length > 0 ? allCaptures : allSimple;
}

export function getLegalMovesForSquare(
  state: CheckersGameState,
  r: number,
  c: number
): CheckersMove[] {
  return getLegalMovesForState(state).filter(
    (m) => m.from[0] === r && m.from[1] === c
  );
}

export function applyCheckersMove(
  state: CheckersGameState,
  from: [number, number],
  to: [number, number]
): { nextState: CheckersGameState; promoted: boolean; captured: boolean } | null {
  if (state.winner) return null;

  const legal = getLegalMovesForState(state);
  const move = legal.find(
    (m) =>
      m.from[0] === from[0] &&
      m.from[1] === from[1] &&
      m.to[0] === to[0] &&
      m.to[1] === to[1]
  );
  if (!move) return null;

  const nextBoard = cloneBoard(state.board);
  const piece = nextBoard[from[0]][from[1]];
  if (!piece) return null;

  nextBoard[from[0]][from[1]] = null;
  let capturedByLight = state.capturedByLight;
  let capturedByDark = state.capturedByDark;

  if (move.captured) {
    nextBoard[move.captured[0]][move.captured[1]] = null;
    if (piece.color === 'light') {
      capturedByLight += 1;
    } else {
      capturedByDark += 1;
    }
  }

  nextBoard[to[0]][to[1]] = { ...piece };

  // Check chain captures if this move was a capture
  let canContinueChain = false;
  if (move.captured) {
    const followUp = getCaptureMovesForPiece(nextBoard, to[0], to[1]);
    if (followUp.length > 0) {
      canContinueChain = true;
    }
  }

  let promoted = false;
  if (!canContinueChain && !piece.isKing) {
    const promoRow = piece.color === 'light' ? 0 : 7;
    if (to[0] === promoRow) {
      nextBoard[to[0]][to[1]] = { color: piece.color, isKing: true };
      promoted = true;
    }
  }

  if (canContinueChain) {
    return {
      promoted: false,
      captured: true,
      nextState: {
        board: nextBoard,
        turn: state.turn,
        mustContinueFrom: [to[0], to[1]],
        moveCount: state.moveCount + 1,
        lastMove: { from, to, captured: true },
        capturedByLight,
        capturedByDark,
        winner: null,
        winReason: null,
      },
    };
  }

  const nextTurn: CheckerColor = state.turn === 'light' ? 'dark' : 'light';
  let opponentPieces = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (nextBoard[r][c]?.color === nextTurn) {
        opponentPieces += 1;
      }
    }
  }

  const candidateState: CheckersGameState = {
    board: nextBoard,
    turn: nextTurn,
    mustContinueFrom: null,
    moveCount: state.moveCount + 1,
    lastMove: { from, to, captured: Boolean(move.captured) },
    capturedByLight,
    capturedByDark,
    winner: null,
    winReason: null,
  };

  if (opponentPieces === 0) {
    candidateState.winner = state.turn;
    candidateState.winReason = 'no-pieces';
  } else if (getLegalMovesForState(candidateState).length === 0) {
    candidateState.winner = state.turn;
    candidateState.winReason = 'no-moves';
  }

  return {
    nextState: candidateState,
    promoted,
    captured: Boolean(move.captured),
  };
}

export function countPieces(board: CheckersBoard): { light: number; dark: number } {
  let light = 0;
  let dark = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p?.color === 'light') light += 1;
      else if (p?.color === 'dark') dark += 1;
    }
  }
  return { light, dark };
}

// Gentle synthesized tactile sound effects via Web Audio API
let sharedGameAudioCtx: AudioContext | null = null;

function getGameAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedGameAudioCtx || sharedGameAudioCtx.state === 'closed') {
    sharedGameAudioCtx = new Ctx();
  }
  if (sharedGameAudioCtx.state === 'suspended') {
    void sharedGameAudioCtx.resume().catch(() => {});
  }
  return sharedGameAudioCtx;
}

export function playCheckerSound(kind: 'move' | 'capture' | 'king' | 'win' | 'chat'): void {
  try {
    const ctx = getGameAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const tone = (freq: number, startOffset: number, dur: number, vol = 0.09, type: OscillatorType = 'triangle') => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(vol, now + startOffset + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.02);
    };

    if (kind === 'move') {
      tone(240, 0, 0.07, 0.08, 'triangle');
    } else if (kind === 'capture') {
      tone(320, 0, 0.07, 0.1, 'triangle');
      tone(440, 0.06, 0.09, 0.09, 'sine');
    } else if (kind === 'king') {
      tone(440, 0, 0.1, 0.09, 'sine');
      tone(554.37, 0.08, 0.12, 0.09, 'sine');
      tone(659.25, 0.16, 0.18, 0.1, 'sine');
    } else if (kind === 'win') {
      tone(523.25, 0, 0.14, 0.1, 'sine');
      tone(659.25, 0.1, 0.14, 0.1, 'sine');
      tone(783.99, 0.2, 0.28, 0.11, 'sine');
    } else if (kind === 'chat') {
      tone(680, 0, 0.06, 0.05, 'sine');
    }
  } catch {
    // Ignore audio context errors
  }
}

/**
 * Compactly encodes an 8x8 checkers board (32 playable dark squares) into a 32-character ASCII string.
 * '.' = empty, 'l' = light normal, 'L' = light king, 'd' = dark normal, 'D' = dark king
 */
export function compactEncodeCheckersBoard(board: CheckersBoard): string {
  let str = '';
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (isDarkSquare(r, c)) {
        const piece = board[r][c];
        if (!piece) {
          str += '.';
        } else if (piece.color === 'light') {
          str += piece.isKing ? 'L' : 'l';
        } else {
          str += piece.isKing ? 'D' : 'd';
        }
      }
    }
  }
  return str;
}

/**
 * Reconstitutes an 8x8 CheckersBoard from a 32-character compact string.
 */
export function compactDecodeCheckersBoard(str: string): CheckersBoard | null {
  if (typeof str !== 'string' || str.length !== 32) return null;
  const board: CheckersBoard = Array.from({ length: 8 }, () => Array<CheckerPiece | null>(8).fill(null));
  let idx = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (isDarkSquare(r, c)) {
        const char = str[idx++];
        if (char === '.') {
          board[r][c] = null;
        } else if (char === 'l') {
          board[r][c] = { color: 'light', isKing: false };
        } else if (char === 'L') {
          board[r][c] = { color: 'light', isKing: true };
        } else if (char === 'd') {
          board[r][c] = { color: 'dark', isKing: false };
        } else if (char === 'D') {
          board[r][c] = { color: 'dark', isKing: true };
        } else {
          return null;
        }
      }
    }
  }
  return board;
}

/**
 * Reconstructs a full CheckersGameState from a snapshot (board, turn, winner)
 */
export function reconstructCheckersState(
  board: CheckersBoard,
  turn: CheckerColor,
  winner: CheckerColor | null = null,
  winReason: 'no-pieces' | 'no-moves' | 'resign' | null = null,
  lastMove: { from: [number, number]; to: [number, number]; captured: boolean } | null = null
): CheckersGameState {
  const counts = countPieces(board);
  return {
    board,
    turn,
    mustContinueFrom: null,
    moveCount: 0,
    lastMove,
    capturedByLight: Math.max(0, 12 - counts.dark),
    capturedByDark: Math.max(0, 12 - counts.light),
    winner,
    winReason,
  };
}
