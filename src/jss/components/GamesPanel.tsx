// @ts-nocheck
/**
 * Games panel — Chess + Ludo, international matchmaking (L3, big
 * round, 18 Nov 2026; backlog §L L3).
 *
 *   POST /api/v1/games/join        { game } -> waiting | matched
 *   POST /api/v1/games/leave       { game }
 *   GET  /api/v1/games/my          -> own queue entries + own matches
 *   GET  /api/v1/games/:id         -> one match + its moves
 *   POST /api/v1/games/:id/move    chess { move: 'e2e4' } | ludo { token }
 *   POST /api/v1/games/:id/roll    ludo only
 *   POST /api/v1/games/:id/resign
 *
 * HONESTY: exactly two games (Chess, Ludo — no cricket, no other
 * game). A match only starts when a second real user joins the same
 * game; there is NO computer opponent and no simulated opponent
 * move. While waiting the panel says so plainly. Every square,
 * token and dice value shown comes from the server match state.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { authHeaders, readBody, resolveEmail, type SectionProps } from './_shared/SectionKit';

export interface GamesPanelProps extends SectionProps {}

type GameKind = 'chess' | 'ludo';

const CHESS_GLYPHS: Record<string, string> = {
  wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
  bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟',
};

function squareName(row: number, col: number): string {
  return `${'abcdefgh'[col]}${8 - row}`;
}

function ludoSquareLabel(steps: number): string {
  if (steps === -1) return 'yard';
  if (steps === 57) return 'home ✓';
  if (steps > 50) return `home stretch ${steps - 50}/6`;
  return `square ${steps}`;
}

export function GamesPanel({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: GamesPanelProps) {
  const email = resolveEmail(userEmail);
  const doFetch = fetchFn ?? fetch;
  const [game, setGame] = useState<GameKind>('chess');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [match, setMatch] = useState<any | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadMine = useCallback(async () => {
    const res = await doFetch(`${baseUrl}/games/my?user_email=${encodeURIComponent(email)}`, {
      headers: authHeaders(csrfToken, 'GET'),
    });
    const body = await readBody(res);
    if (!res.ok) {
      setError(body?.error?.message ?? 'Could not load your games.');
      return;
    }
    const queued = (body.queue ?? []).some((q: any) => q.game === game);
    setWaiting(queued);
    const active = (body.matches ?? []).find((m: any) => m.status === 'active' && m.game === game)
      ?? (body.matches ?? []).find((m: any) => m.game === game)
      ?? null;
    if (active) setMatch(active);
  }, [doFetch, baseUrl, csrfToken, email, game]);

  const loadMatch = useCallback(async (id: string) => {
    const res = await doFetch(`${baseUrl}/games/${encodeURIComponent(id)}?user_email=${encodeURIComponent(email)}`, {
      headers: authHeaders(csrfToken, 'GET'),
    });
    const body = await readBody(res);
    if (res.ok && body?.match) setMatch(body.match);
  }, [doFetch, baseUrl, csrfToken, email]);

  useEffect(() => {
    if (skipInitialLoad) return;
    loadMine().catch(() => setError('Chat backend unavailable — kuch der baad dobara koshish karain.'));
  }, [loadMine, skipInitialLoad]);

  // While waiting or playing, refresh so a second player joining or
  // an opponent's move shows up without a manual reload.
  useEffect(() => {
    if (skipInitialLoad || (!waiting && !match)) return;
    const t = setInterval(() => {
      if (match?.id) loadMatch(match.id).catch(() => {});
      else loadMine().catch(() => {});
    }, 5000);
    return () => clearInterval(t);
  }, [waiting, match, loadMine, loadMatch, skipInitialLoad]);

  async function post(path: string, body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await doFetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ user_email: email, ...body }),
      });
      const data = await readBody(res);
      if (!res.ok) {
        setError(data?.error?.message ?? 'Something went wrong.');
        return null;
      }
      return data;
    } catch {
      setError('Chat backend unavailable — kuch der baad dobara koshish karain.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function join() {
    const data = await post('/games/join', { game });
    if (!data) return;
    if (data.status === 'matched' && data.match) {
      setMatch(data.match);
      setWaiting(false);
      setNotice('Matched — your match has begun. White (Chess) / Red (Ludo) moves first.');
    } else {
      setWaiting(true);
      setNotice('Waiting for another player to start the same game. There is no computer opponent — the match begins when a second player joins.');
    }
  }

  async function leave() {
    const data = await post('/games/leave', { game });
    if (data) { setWaiting(false); setNotice('You left the queue.'); }
  }

  async function resign() {
    if (!match?.id) return;
    const data = await post(`/games/${encodeURIComponent(match.id)}/resign`, {});
    if (data?.match) setMatch(data.match);
  }

  async function chessClick(row: number, col: number) {
    if (!match || match.game !== 'chess' || match.status !== 'active') return;
    const sq = squareName(row, col);
    const myColour = match.player1Email === email ? 'w' : 'b';
    const piece = match.state?.board?.[row]?.[col] as string | null;
    if (!selected) {
      if (piece && piece[0] === myColour && match.turnEmail === email) setSelected(sq);
      return;
    }
    if (selected === sq) { setSelected(null); return; }
    if (piece && piece[0] === myColour) { setSelected(sq); return; }
    const data = await post(`/games/${encodeURIComponent(match.id)}/move`, { move: `${selected}${sq}` });
    setSelected(null);
    if (data?.match) {
      setMatch(data.match);
      if (data.result === 'checkmate') setNotice(`Checkmate — ${data.winnerEmail === email ? 'you win!' : 'your opponent wins.'}`);
      else if (data.result === 'stalemate') setNotice('Stalemate — the game is a draw.');
      else if (data.result === 'draw') setNotice('Draw.');
      else if (data.inCheck) setNotice('Check!');
    }
  }

  async function rollDice() {
    if (!match) return;
    const data = await post(`/games/${encodeURIComponent(match.id)}/roll`, {});
    if (data?.match) {
      setMatch(data.match);
      if (data.forfeited) setNotice('Three 6s in a row — your turn is forfeited.');
      else if ((data.legalTokens ?? []).length === 0) setNotice(`You rolled ${data.dice} but no token can move — turn passes.`);
      else setNotice(`You rolled ${data.dice} — move a token.`);
    }
  }

  async function ludoMove(token: number) {
    if (!match) return;
    const data = await post(`/games/${encodeURIComponent(match.id)}/move`, { token });
    if (data?.match) {
      setMatch(data.match);
      if (data.moved === false) setNotice(data.reason ?? 'No move was possible — turn passes.');
      else if (data.won) setNotice('You won the Ludo match!');
      else if (data.captured) setNotice('You captured an opponent token — roll again!');
      else if (data.extraTurn) setNotice('Extra turn — roll again!');
    }
  }

  const myTurn = match?.status === 'active' && match?.turnEmail === email;
  const board: (string | null)[][] = match?.game === 'chess' ? (match.state?.board ?? []) : [];
  const ludoTokens = match?.game === 'ludo' ? match.state?.tokens : null;
  const myLudoColour = match?.game === 'ludo' ? (match.player1Email === email ? 'red' : 'yellow') : null;

  return (
    <section aria-label="Games — Chess and Ludo" data-testid="games-panel">
      <h2>Games</h2>
      <p>Play Chess or Ludo against another real player.</p>

      <div role="tablist" aria-label="Choose a game">
        {(['chess', 'ludo'] as GameKind[]).map((g) => (
          <button
            key={g}
            type="button"
            role="tab"
            aria-selected={game === g}
            disabled={busy || !!match?.id && match.status === 'active'}
            onClick={() => { setGame(g); setMatch(null); setWaiting(false); setSelected(null); setNotice(null); setError(null); }}
          >
            {g === 'chess' ? 'Chess' : 'Ludo'}
          </button>
        ))}
      </div>

      {error && <p role="alert">{error}</p>}
      {notice && <p>{notice}</p>}

      {!match && !waiting && (
        <button type="button" disabled={busy} onClick={join}>
          {game === 'chess' ? 'Play Chess — join the queue' : 'Play Ludo — join the queue'}
        </button>
      )}
      {waiting && !match && (
        <div>
          <p>Waiting for another player to start {game === 'chess' ? 'Chess' : 'Ludo'}… Keep this page open — the match begins as soon as a second player joins.</p>
          <button type="button" disabled={busy} onClick={leave}>Leave the queue</button>
          <button type="button" disabled={busy} onClick={() => loadMine()}>Check now</button>
        </div>
      )}

      {match && (
        <div>
          <p>
            {match.game === 'chess' ? 'Chess' : 'Ludo'} vs {match.player1Email === email ? match.player2Email : match.player1Email}
            {' — '}{match.status === 'finished'
              ? (match.result === 'checkmate' ? `Checkmate — ${match.winnerEmail === email ? 'you win!' : 'your opponent wins.'}`
                : match.result === 'stalemate' ? 'Stalemate — draw.'
                : match.result === 'draw' ? 'Draw.'
                : match.result === 'win' ? (match.winnerEmail === email ? 'You won!' : 'Your opponent won.')
                : `Finished — ${match.winnerEmail === email ? 'you win!' : 'your opponent wins.'}`)
              : (myTurn ? 'Your turn.' : "Your opponent's turn — wait for their move.")}
          </p>
          <button type="button" disabled={busy} onClick={() => loadMatch(match.id)}>Refresh</button>
          {match.status === 'active' && (
            <button type="button" disabled={busy} onClick={resign}>Resign</button>
          )}

          {match.game === 'chess' && board.length === 8 && (
            <div aria-label="Chess board">
              {match.state?.turn && <p>Turn: {match.state.turn === 'white' ? 'White' : 'Black'}{match.state && isKingInCheck(match.state) ? ' — check!' : ''}</p>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 2.5rem)', gap: 0 }}>
                {board.map((rowArr, r) => rowArr.map((piece, c) => {
                  const sq = squareName(r, c);
                  const dark = (r + c) % 2 === 1;
                  return (
                    <button
                      key={sq}
                      type="button"
                      aria-label={`${sq}${piece ? ` ${piece}` : ' empty'}${selected === sq ? ' (selected)' : ''}`}
                      onClick={() => chessClick(r, c)}
                      style={{
                        width: '2.5rem', height: '2.5rem', fontSize: '1.4rem',
                        background: selected === sq ? '#ffd54f' : dark ? '#8a6d4b' : '#f0d9b5',
                        border: '1px solid #555', cursor: 'pointer', padding: 0,
                      }}
                    >
                      {piece ? CHESS_GLYPHS[piece] ?? piece : ''}
                    </button>
                  );
                }))}
              </div>
              <p>Tap one of your pieces, then tap where it should go. Pawn promotion is to queen. {selected ? `Selected: ${selected} — tap a destination.` : ''}</p>
            </div>
          )}

          {match.game === 'ludo' && ludoTokens && (
            <div aria-label="Ludo board">
              <p>
                You are {myLudoColour}. Dice: {match.state?.pendingDice ?? match.state?.lastDice ?? '— not rolled yet'}
                {match.state?.pendingDice !== null && match.state?.pendingDice !== undefined ? ' — move a token now.' : ''}
              </p>
              <button type="button" disabled={busy || !myTurn || (match.state?.pendingDice !== null && match.state?.pendingDice !== undefined)} onClick={rollDice}>
                Roll the dice
              </button>
              {(['red', 'yellow'] as const).map((colour) => (
                <div key={colour}>
                  <h3>{colour === 'red' ? 'Red' : 'Yellow'}{colour === myLudoColour ? ' (you)' : ''} — turn: {match.state?.turn === colour ? 'yes' : 'no'}</h3>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    {ludoTokens[colour].map((steps: number, i: number) => (
                      <button
                        key={i}
                        type="button"
                        disabled={busy || !myTurn || colour !== myLudoColour || match.state?.pendingDice === null || match.state?.pendingDice === undefined}
                        onClick={() => ludoMove(i)}
                        aria-label={`${colour} token ${i + 1}: ${ludoSquareLabel(steps)}`}
                      >
                        {colour === 'red' ? '🔴' : '🟡'} {i + 1}: {ludoSquareLabel(steps)}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <p>6 to leave the yard. Exact roll needed to finish.</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Client-side check display only (the server is the authority —
// this never decides legality). */
function isKingInCheck(state: any): boolean {
  if (!state?.board) return false;
  const turn = state.turn === 'white' ? 'wK' : 'bK';
  let kr = -1, kc = -1;
  state.board.forEach((row: any[], r: number) => row.forEach((cell: any, c: number) => {
    if (cell === turn) { kr = r; kc = c; }
  }));
  if (kr < 0) return false;
  const foe = state.turn === 'white' ? 'b' : 'w';
  // Pawn attacks.
  const pr = state.turn === 'white' ? kr + 1 : kr - 1;
  for (const dc of [-1, 1]) {
    if (state.board[pr]?.[kc + dc] === `${foe}P`) return true;
  }
  // Knight attacks.
  for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
    if (state.board[kr + dr]?.[kc + dc] === `${foe}N`) return true;
  }
  return false;
}

export default GamesPanel;
