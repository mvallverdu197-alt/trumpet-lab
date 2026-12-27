// Spaced-repetition skill engine, Boss unlocks & Physiological Routine Builder

export function getExerciseProgress(state, ex) {
  const saved = state.progress[ex.id] || {};
  return {
    targetBpm: saved.targetBpm || ex.defaultBpm || 76,
    bestBpm: saved.bestBpm || 0,
    streakGreen: saved.streakGreen || 0,
    lastPlayed: saved.lastPlayed || null,
    variationIdx: saved.variationIdx || 0,
    history: saved.history || [],
    completedFragments: saved.completedFragments || []
  };
}

export function daysSince(isoDate) {
  if (!isoDate) return 999;
  const diff = Date.now() - new Date(isoDate).getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24));
}

export function isOxidized(state, ex) {
  const prog = getExerciseProgress(state, ex);
  if (!prog.lastPlayed) return false;
  return daysSince(prog.lastPlayed) >= 14;
}

export function isBossUnlocked(catalog, state, ex) {
  if (ex.role !== 'boss') return true;
  if (state.settings.freeUnlockBosses) return true;
  const prereqs = ex.prereqs || [];
  if (!prereqs.length) return true;
  return prereqs.every((pid) => {
    const p = state.progress[pid];
    if (!p || !p.history || !p.history.length) return false;
    const hasGreen = p.history.some((h) => h.rating === 'green');
    return hasGreen || p.history.length >= 2;
  });
}

export function getPillarScores(catalog, state) {
  const scores = {};
  for (const pillar of catalog.pillars) {
    const exs = catalog.exercises.filter((e) => e.pillar === pillar.id);
    if (!exs.length) { scores[pillar.id] = 0; continue; }
    let total = 0;
    for (const ex of exs) {
      const p = getExerciseProgress(state, ex);
      if (!p.history.length) continue;
      const bpmRatio = ex.maxBpm > ex.minBpm
        ? Math.min(1, Math.max(0.25, (p.bestBpm - ex.minBpm) / (ex.maxBpm - ex.minBpm)))
        : 0.5;
      const freshness = Math.max(0.55, 1 - Math.max(0, daysSince(p.lastPlayed) - 7) * 0.02);
      total += Math.min(100, (35 + bpmRatio * 65) * freshness);
    }
    scores[pillar.id] = Math.round(total / Math.max(3, Math.min(exs.length, 6)));
  }
  return scores;
}

export function suggestLeastPracticedKey(catalog, state) {
  const keys = catalog.keys;
  let minCount = Infinity;
  let candidates = [];
  for (const k of keys) {
    const c = state.keyStats[k] || 0;
    if (c < minCount) {
      minCount = c;
      candidates = [k];
    } else if (c === minCount) {
      candidates.push(k);
    }
  }
  return candidates[Math.floor(Math.random() * candidates.length)] || 'Do';
}

function scoreExerciseForSelection(state, ex, lipState) {
  const prog = getExerciseProgress(state, ex);
  const days = daysSince(prog.lastPlayed);
  let score = 0;

  // Prefer exercises due for review or oxidized
  if (prog.lastPlayed && days >= 14) score += 38;
  else if (!prog.lastPlayed) score += 22;
  else if (days >= 3) score += 16;
  else score -= 18; // avoid immediate repeat

  // If last attempt was red, prioritize quick revisit
  const last = prog.history[prog.history.length - 1];
  if (last && last.rating === 'red' && days >= 1) score += 28;

  // Lip state adaptation
  if (lipState === 'reentry') {
    if (ex.level === 1) score += 30;
    else if (ex.level === 2) score += 6;
    else score -= 35;
    if (ex.fatigue >= 3) score -= 22;
  } else if (lipState === 'recovery') {
    if (ex.fatigue === 1) score += 35;
    else if (ex.fatigue === 2) score -= 10;
    else score -= 45;
  } else if (lipState === 'peak') {
    if (ex.level >= 2) score += 20;
    if (ex.level === 3) score += 12;
  }

  // Slight randomness so regenerating gives fresh sessions
  score += Math.random() * 16;
  return score;
}

export function generateLabRoutine(catalog, state, { durationMin = 35, focus = 'equilibrat', lipState = 'reentry' }) {
  const all = catalog.exercises;
  const usedIds = new Set();
  const routine = [];
  let totalMin = 0;

  const pickBest = (pool) => {
    const avail = pool.filter((e) => !usedIds.has(e.id));
    if (!avail.length) return null;
    avail.sort((a, b) => scoreExerciseForSelection(state, b, lipState) - scoreExerciseForSelection(state, a, lipState));
    const chosen = avail[0];
    usedIds.add(chosen.id);
    return chosen;
  };

  const wrapItem = (ex, slotLabel) => {
    const prog = getExerciseProgress(state, ex);
    const varIdx = Math.min(prog.variationIdx, (ex.variations || []).length - 1);
    totalMin += ex.durationMin || 8;
    return {
      ...ex,
      slotLabel,
      targetBpm: prog.targetBpm,
      variationIdx: Math.max(0, varIdx),
      suggestedKey: ex.keysSupported ? suggestLeastPracticedKey(catalog, state) : null,
      oxidized: isOxidized(state, ex)
    };
  };

  // 1. Escalfament fisiològic
  const warmupPool = all.filter((e) => e.role === 'warmup');
  const warmup = pickBest(warmupPool);
  if (warmup) routine.push(wrapItem(warmup, '1. Escalfament'));

  // Determine main pillar
  let mainPillar = focus;
  if (focus === 'equilibrat') {
    const scores = getPillarScores(catalog, state);
    const core = ['so', 'flexibilitat', 'agilitat', 'picat'];
    core.sort((a, b) => (scores[a] || 0) - (scores[b] || 0));
    mainPillar = core[0];
  }

  // 2. Bloc Principal
  let mainPool = all.filter((e) =>
    e.pillar === mainPillar &&
    e.role !== 'cooldown' &&
    isBossUnlocked(catalog, state, e)
  );
  if (!mainPool.length) {
    // Fallback if user chose 'estudis' before unlocking any boss
    mainPool = all.filter((e) => e.pillar === 'estudis');
  }
  const main1 = pickBest(mainPool);
  if (main1) routine.push(wrapItem(main1, '2. Bloc Principal'));

  // 3. Bloc Secundari (if duration >= 30) — avoid stacking two high-fatigue items
  if (durationMin >= 30) {
    const prevFatigue = main1 ? main1.fatigue : 1;
    const secondaryPool = all.filter((e) =>
      e.pillar !== mainPillar &&
      e.pillar !== 'estudis' &&
      e.role !== 'cooldown' &&
      (prevFatigue >= 3 ? e.fatigue <= 2 : true)
    );
    const sec1 = pickBest(secondaryPool);
    if (sec1) routine.push(wrapItem(sec1, '3. Manteniment'));
  }

  // 4. Segon bloc principal o Transferència Musical (Boss) if duration >= 45
  if (durationMin >= 45) {
    if (lipState !== 'recovery') {
      const unlockedBosses = all.filter((e) => e.role === 'boss' && isBossUnlocked(catalog, state, e));
      const boss = pickBest(unlockedBosses.length ? unlockedBosses : all.filter((e) => e.bossGroup === 'estil'));
      if (boss) routine.push(wrapItem(boss, '4. Transferència Musical'));
    } else {
      const gentle = pickBest(all.filter((e) => e.fatigue === 1 && e.role !== 'cooldown'));
      if (gentle) routine.push(wrapItem(gentle, '4. Flux i Relaxació'));
    }
  }

  // 5. Extra block for 75 min sessions
  if (durationMin >= 65) {
    const extra = pickBest(all.filter((e) => e.pillar !== 'estudis' && e.role !== 'cooldown'));
    if (extra) routine.push(wrapItem(extra, '5. Aprofundiment'));
  }

  // 6. Warm-down (Pedals or Long Notes) for 50+ min or recovery
  if (durationMin >= 50 || lipState === 'recovery') {
    const cd = pickBest(all.filter((e) => e.role === 'cooldown' || e.id === 'schloss-long'));
    if (cd) routine.push(wrapItem(cd, 'Refredament (Warm-down)'));
  }

  return {
    mode: 'lab',
    params: { durationMin, focus, lipState },
    estimatedMin: totalMin,
    items: routine
  };
}

export function buildFiveWeeksRoutine(catalog, state, weekNum, dose = 'reentry') {
  const weekObj = catalog.fiveWeeks.weeks.find((w) => w.week === Number(weekNum)) || catalog.fiveWeeks.weeks[0];
  const steps = weekObj.steps.filter((s) => (dose === 'full' ? true : s.reentry));
  const items = steps.map((s, idx) => ({
    id: s.id,
    title: s.title,
    pillar: 'so',
    level: weekObj.week <= 2 ? 1 : weekObj.week <= 4 ? 2 : 3,
    role: s.isWarmup ? 'warmup' : 'main',
    bookId: s.bookId,
    page: s.page,
    endPage: s.endPage || s.page,
    reversePages: !!s.reversePages,
    rotation: s.rotation || 0,
    pageRotations: s.pageRotations || null,
    defaultBpm: s.bpm || 60,
    targetBpm: (state.progress[s.id]?.targetBpm) || s.bpm || 60,
    minBpm: 50,
    maxBpm: 120,
    timeSig: '4/4',
    durationMin: dose === 'full' ? s.minFull : s.minShort,
    variations: ['Sessió Guiada'],
    variationIdx: 0,
    note: s.note,
    restSec: 30,
    slotLabel: `Pas ${idx + 1} · Setmana ${weekObj.week}`
  }));

  const estimatedMin = items.reduce((acc, it) => acc + (it.durationMin || 5), 0);
  return {
    mode: 'fiveweeks',
    week: weekObj,
    dose,
    estimatedMin,
    items
  };
}

export function recordPracticeResult(catalog, state, { ex, bpm, rating, key, variation, fragment }) {
  const prev = getExerciseProgress(state, ex);
  const nowIso = new Date().toISOString();
  const cleanBpm = Math.max(30, Math.min(240, Math.round(Number(bpm) || prev.targetBpm)));

  let nextTarget = prev.targetBpm;
  let nextStreak = prev.streakGreen;
  let nextVarIdx = prev.variationIdx;
  let feedback = '';

  if (rating === 'green') {
    nextStreak += 1;
    if (nextStreak >= 2) {
      nextStreak = 0;
      const maxB = ex.maxBpm || 140;
      if (cleanBpm + 4 <= maxB) {
        nextTarget = Math.max(nextTarget, cleanBpm) + 4;
        feedback = `🔥 2 verds seguits! Pujant objectiu a ${nextTarget} BPM.`;
      } else if (ex.variations && nextVarIdx < ex.variations.length - 1) {
        nextVarIdx += 1;
        nextTarget = ex.defaultBpm || 80;
        feedback = `🚀 Tempo dominat! Desbloquejada nova variació: "${ex.variations[nextVarIdx]}".`;
      } else {
        feedback = `🏆 Exercici consolidat a ${cleanBpm} BPM!`;
      }
    } else {
      nextTarget = Math.max(nextTarget, cleanBpm);
      feedback = `🟢 Molt bé! 1 verd més a ${cleanBpm} BPM i pugem nivell.`;
    }
  } else if (rating === 'yellow') {
    nextStreak = 0;
    nextTarget = cleanBpm;
    feedback = `🟡 Consolidant a ${cleanBpm} BPM. Mantindrem aquest tempo el pròxim dia.`;
  } else {
    nextStreak = 0;
    nextTarget = Math.max(ex.minBpm || 50, cleanBpm - 4);
    feedback = `🔴 Cap problema! Baixem objectiu a ${nextTarget} BPM per polir-lo net aviat.`;
  }

  const completedFragments = [...prev.completedFragments];
  if (fragment && rating === 'green' && !completedFragments.includes(fragment)) {
    completedFragments.push(fragment);
  }

  const entry = {
    date: nowIso,
    bpm: cleanBpm,
    rating,
    key: key || null,
    variation: variation || null,
    fragment: fragment || null
  };

  state.progress[ex.id] = {
    targetBpm: nextTarget,
    bestBpm: Math.max(prev.bestBpm, rating !== 'red' ? cleanBpm : prev.bestBpm),
    streakGreen: nextStreak,
    lastPlayed: nowIso,
    variationIdx: nextVarIdx,
    history: [...prev.history, entry].slice(-60),
    completedFragments
  };

  state.sessions.unshift({
    date: nowIso,
    exId: ex.id,
    title: ex.title,
    pillar: ex.pillar,
    bpm: cleanBpm,
    rating,
    key: key || null,
    variation: variation || null,
    durationMin: ex.durationMin || 8
  });
  if (state.sessions.length > 250) state.sessions.length = 250;

  if (key) {
    state.keyStats[key] = (state.keyStats[key] || 0) + 1;
  }

  return feedback;
}
