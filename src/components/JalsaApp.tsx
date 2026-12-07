"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { CATALOG, CATALOG_BY_ID } from "@/data/catalog";
import { LANGUAGES } from "@/lib/languages";
import { canSearch, resolveMany } from "@/lib/resolve";
import { buildSet, ENDLESS_SHAPE_SONGS, songCountFor } from "@/lib/setBuilder";
import { allTempos, customSongs, deleteSet, isPlayable, savedSets, skipPenalties } from "@/lib/store";
import type { LanguageId, SavedSet, SetAnswers, Song } from "@/lib/types";
import { Landing } from "./Landing";
import { Party } from "./Party";
import { SearchSheet } from "./SearchSheet";
import { SetPreview } from "./SetPreview";
import { Wizard } from "./Wizard";

type View = "home" | "setup" | "preview" | "party";

export function JalsaApp() {
  const [view, setView] = useState<View>("home");
  const [searchOn, setSearchOn] = useState(false);
  const mounted = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const [answers, setAnswers] = useState<SetAnswers | null>(null);
  const [songs, setSongs] = useState<Song[]>([]);
  const [resolving, setResolving] = useState<{ done: number; total: number } | null>(null);
  const [setsVersion, setSetsVersion] = useState(0);
  const [adding, setAdding] = useState(false);
  const [partyKey, setPartyKey] = useState(0);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sets = useMemo(() => (mounted ? savedSets() : []), [mounted, setsVersion]);
  const refreshSets = () => setSetsVersion((v) => v + 1);

  useEffect(() => {
    canSearch().then(setSearchOn);
  }, []);

  /** Songs the set builder may use: everything if search works, else only ones with known videos. */
  const pool = useMemo(
    () => (mounted ? (searchOn ? CATALOG : CATALOG.filter(isPlayable)) : []),
    [mounted, searchOn],
  );

  const counts = useMemo(() => {
    const c = Object.fromEntries(LANGUAGES.map((l) => [l.id, 0])) as Record<LanguageId, number>;
    for (const s of pool) c[s.lang] += 1;
    return c;
  }, [pool]);

  const resolveSet = useCallback(async (list: Song[]) => {
    const todo = list.filter((s) => !isPlayable(s));
    if (!todo.length) {
      setResolving(null);
      return;
    }
    setResolving({ done: 0, total: todo.length });
    await resolveMany(todo, (done, total) => setResolving({ done, total }));
    setSongs((cur) => cur.slice());
  }, []);

  const build = useCallback(
    (a: SetAnswers) => {
      const count = songCountFor(a.minutes);
      const list = buildSet(pool, a, {
        count,
        total: a.minutes ? count : ENDLESS_SHAPE_SONGS,
        penalty: skipPenalties(),
        tempos: allTempos(),
      });
      setSongs(list);
      void resolveSet(list);
    },
    [pool, resolveSet],
  );

  const onWizardDone = (a: SetAnswers) => {
    setAnswers(a);
    build(a);
    setView("preview");
    window.scrollTo({ top: 0 });
  };

  const playSet = (set: SavedSet) => {
    const custom = new Map([...customSongs(), ...set.custom].map((s) => [s.id, s]));
    const list = set.songIds.map((id) => CATALOG_BY_ID[id] ?? custom.get(id)).filter((s): s is Song => !!s);
    setAnswers(set.answers);
    setSongs(list);
    void resolveSet(list);
    setView("preview");
  };

  if (view === "party" && answers) {
    return (
      <Party
        key={partyKey}
        answers={answers}
        songs={songs.filter(isPlayable)}
        catalog={pool}
        onExit={() => {
          refreshSets();
          setView("home");
        }}
      />
    );
  }

  if (view === "setup") {
    return (
      <Wizard
        counts={counts}
        initial={answers ?? undefined}
        onDone={onWizardDone}
        onHome={() => setView("home")}
      />
    );
  }

  if (view === "preview" && answers) {
    return (
      <>
        <SetPreview
          answers={answers}
          songs={songs}
          resolving={resolving}
          onChange={setSongs}
          onRebuild={() => build(answers)}
          onBack={() => setView("setup")}
          onAdd={() => setAdding(true)}
          onStart={() => {
            setPartyKey((k) => k + 1);
            setView("party");
          }}
        />
        <SearchSheet
          open={adding}
          playNextLabel="Play first"
          onClose={() => setAdding(false)}
          onPick={(song, how) =>
            setSongs((cur) => {
              const rest = cur.filter((s) => s.id !== song.id);
              return how === "next" ? [song, ...rest] : [...rest, song];
            })
          }
        />
      </>
    );
  }

  return (
    <Landing
      onStart={() => setView("setup")}
      sets={sets}
      onPlaySet={playSet}
      onDeleteSet={(id) => {
        deleteSet(id);
        refreshSets();
      }}
      totalSongs={mounted ? pool.length : CATALOG.length}
    />
  );
}

const noopSubscribe = () => () => {};
