export const PRESENCE_MS = 45_000;
export const INVITE_MS = 24 * 60 * 60 * 1000;

export function updateStreak(user, now) {
  const day = Math.floor((now + 5 * 3600_000) / 86_400_000);
  if (day === user.lastPlayedDay) return;
  user.streak = day === user.lastPlayedDay + 1 ? (user.streak ?? 0) + 1 : 1;
  user.lastPlayedDay = day;
}

export function profile(id, user, now, extra = []) {
  const draughts = user.draughts ?? {
    elo: 1200,
    played: 0,
    ratings: {},
    wins: 0,
    draws: 0,
    losses: 0,
  };
  const wins = user.wins ?? 0;
  const draws = user.draws ?? 0;
  const losses = user.losses ?? 0;
  const day = Math.floor((now + 5 * 3600_000) / 86_400_000);
  const streak = day - (user.lastPlayedDay ?? 0) <= 1 ? (user.streak ?? 0) : 0;
  const league =
    user.elo >= 1800
      ? "Olmos"
      : user.elo >= 1500
        ? "Oltin"
        : user.elo >= 1300
          ? "Kumush"
          : "Bronza";
  const awards = [
    ...(user.played + draughts.played ? ["Birinchi reytingli partiya"] : []),
    ...(wins ? ["Birinchi g‘alaba"] : []),
    ...(wins >= 10 ? ["O‘nta g‘alaba"] : []),
    ...((user.mates ?? 0) >= 5 ? ["Mat ustasi"] : []),
    ...(draughts.wins ? ["Shashkada ilk g‘alaba"] : []),
    ...extra,
  ];
  return {
    id,
    name: user.name,
    handle: user.handle,
    country: user.country ?? null,
    league,
    streak,
    views: user.views ?? 0,
    draughts: { wins: 0, draws: 0, losses: 0, ratings: {}, ...draughts },
    elo: user.elo,
    played: user.played,
    ratings: user.ratings ?? {},
    wins,
    draws,
    losses,
    level:
      1 +
      Math.floor(
        (user.played + draughts.played + (wins + (draughts.wins ?? 0)) * 2) / 5,
      ),
    awards,
    joined: user.joined ?? null,
    friendsCount: (user.friends ?? []).length,
    online: now - (user.seen ?? 0) < PRESENCE_MS,
  };
}

export function updateFriend(users, me, id, target, action) {
  const other = Object.hasOwn(users, target) ? users[target] : null;
  if (!other || target === id) throw Error("O‘yinchi topilmadi");
  me.friends ??= [];
  other.friends ??= [];
  me.incoming ??= [];
  other.incoming ??= [];
  if (action === "friendRemove") {
    me.friends = me.friends.filter((friend) => friend !== target);
    other.friends = other.friends.filter((friend) => friend !== id);
    other.incoming = other.incoming.filter((friend) => friend !== id);
    return;
  }
  if (me.incoming.includes(target)) {
    me.incoming = me.incoming.filter((friend) => friend !== target);
    if (action !== "friendDecline" && !me.friends.includes(target)) {
      me.friends.push(target);
      other.friends.push(id);
    }
    return;
  }
  if (action !== "friendRequest") throw Error("Do‘stlik so‘rovi topilmadi");
  if (!me.friends.includes(target) && !other.incoming.includes(id)) {
    if (other.incoming.length >= 100)
      throw Error("O‘yinchining so‘rovlar ro‘yxati to‘lgan");
    other.incoming.push(id);
  }
}

export function roundRobin(players) {
  const seats = [...players];
  if (seats.length % 2) seats.push(null);
  return Array.from({ length: seats.length - 1 }, (_, round) => {
    const pairs = [];
    for (let i = 0; i < seats.length / 2; i++) {
      const a = seats[i];
      const b = seats[seats.length - 1 - i];
      if (a && b) pairs.push((round + i) % 2 ? [b, a] : [a, b]);
    }
    seats.splice(1, 0, seats.pop());
    return pairs;
  });
}

export function standings(tournament, games) {
  const excluded = new Set(tournament.disqualified ?? []);
  const points = Object.fromEntries(tournament.players.map((id) => [id, 0]));
  const wins = { ...points };
  for (const id of tournament.games) {
    const g = games[id];
    if (!g?.result || g.result === "aborted") continue;
    if (excluded.has(g.w) || excluded.has(g.b)) continue;
    if (g.result === "draw") {
      points[g.w] += 0.5;
      points[g.b] += 0.5;
    } else {
      points[g[g.result]]++;
      wins[g[g.result]]++;
    }
  }
  return Object.keys(points)
    .filter((id) => !excluded.has(id))
    .map((id) => ({ id, points: points[id], wins: wins[id] }))
    .sort((a, b) => b.points - a.points || b.wins - a.wins);
}

export function winners(tournament, games) {
  if (!tournament.done || tournament.pendingReports) return [];
  const rows = standings(tournament, games);
  return rows
    .filter(
      (row) =>
        row.points > 0 &&
        row.points === rows[0]?.points &&
        row.wins === rows[0]?.wins,
    )
    .map((row) => row.id);
}
