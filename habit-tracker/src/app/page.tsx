'use client';

import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import styles from "./page.module.css";

type Habit = {
  id: string;
  name: string;
  importance: number;
  createdAt: string;
  log: Record<string, number>;
};

type GratitudeEntry = {
  date: string;
  prompt: string;
  entry: string;
  createdAt: string;
};

type StoredState = {
  habits: Habit[];
  gratitudeEntries: GratitudeEntry[];
  premiumEnabled: boolean;
};

const STORAGE_KEY = "habit-tracker-state-v1";

const GRATITUDE_PROMPTS = [
  "What is one moment from today that you are grateful for?",
  "Write about someone who made you smile today.",
  "Name one habit that moved you closer to your goals.",
  "Which small win today deserves a celebration?",
  "Recall a kind word someone shared with you recently.",
  "Describe a challenge you handled better than expected.",
  "What did you learn today that you're thankful for?",
  "Who supported you this week and how did it help?",
  "What made you feel energized today?",
  "Write down one thing you appreciate about yourself.",
  "What part of your routine are you most proud of?",
  "Name a habit that felt easier today than before.",
  "Who inspired you recently and why?",
  "What habit are you excited to build next?",
  "Share a moment of calm or peace from today.",
];

const REPORT_LABELS = {
  weekly: "Past 7 days",
  monthly: "This month",
  yearly: "Year to date",
};

const now = () => new Date();

const formatDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const parseDateKey = (key: string) => {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
};

const toDisplayDate = (key: string) =>
  parseDateKey(key).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

const generateId = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const initialState: StoredState = {
  habits: [],
  gratitudeEntries: [],
  premiumEnabled: false,
};

const getMonthRange = (date: Date) => {
  const start = new Date(date.getFullYear(), date.getMonth(), 1);
  const end = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  start.setHours(0, 0, 0, 0);
  end.setHours(23, 59, 59, 999);
  return { start, end };
};

const getYearRange = (date: Date) => {
  const start = new Date(date.getFullYear(), 0, 1);
  const end = new Date(date.getFullYear(), 11, 31, 23, 59, 59, 999);
  return { start, end };
};

const clampImportance = (value: number) => Math.min(5, Math.max(1, value));

const seededPromptIndex = (dateKey: string) => {
  let hash = 0;
  for (let i = 0; i < dateKey.length; i += 1) {
    hash = (hash << 5) - hash + dateKey.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % GRATITUDE_PROMPTS.length;
  return index;
};

const habitSort = (habits: Habit[]) =>
  [...habits].sort((a, b) => {
    if (a.importance === b.importance) {
      return a.createdAt.localeCompare(b.createdAt);
    }
    return a.importance - b.importance;
  });

const minutesToHours = (minutes: number) => {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
};

type ReportRange = "weekly" | "monthly" | "yearly";

type ReportRow = {
  habitId: string;
  habitName: string;
  totalMinutes: number;
  daysTracked: number;
  averageMinutes: number;
  adherence: number;
};

const reportRangeToDates = (range: ReportRange, reference: Date) => {
  switch (range) {
    case "weekly": {
      const end = new Date(reference);
      end.setHours(23, 59, 59, 999);
      const start = new Date(end);
      start.setDate(start.getDate() - 6);
      start.setHours(0, 0, 0, 0);
      return { start, end };
    }
    case "monthly":
      return getMonthRange(reference);
    case "yearly":
    default:
      return getYearRange(reference);
  }
};

const calculateReport = (
  habits: Habit[],
  range: ReportRange,
  reference: Date
): ReportRow[] => {
  const { start, end } = reportRangeToDates(range, reference);
  const totalDays =
    Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;

  return habits.map((habit) => {
    const dates = Object.entries(habit.log);
    let totalMinutes = 0;
    let trackedDays = 0;

    dates.forEach(([dateKey, minutes]) => {
      const date = parseDateKey(dateKey);
      if (date >= start && date <= end) {
        totalMinutes += minutes;
        if (minutes > 0) {
          trackedDays += 1;
        }
      }
    });

    const average = trackedDays > 0 ? totalMinutes / trackedDays : 0;
    const adherence = totalDays > 0 ? Math.round((trackedDays / totalDays) * 100) : 0;

    return {
      habitId: habit.id,
      habitName: habit.name,
      totalMinutes,
      daysTracked: trackedDays,
      averageMinutes: average,
      adherence,
    };
  });
};

const getDailySummary = (habits: Habit[], dateKey: string) => {
  const total = habits.reduce(
    (sum, habit) => sum + (habit.log[dateKey] ?? 0),
    0
  );
  return {
    totalMinutes: total,
  };
};

export default function HomePage() {
  const [state, setState] = useState<StoredState>(initialState);
  const [selectedDate, setSelectedDate] = useState(() => formatDateKey(now()));
  const [newHabitName, setNewHabitName] = useState("");
  const [newHabitImportance, setNewHabitImportance] = useState(3);
  const [gratitudeDraft, setGratitudeDraft] = useState("");
  const [premiumEvaluation, setPremiumEvaluation] = useState<string | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = window.localStorage.getItem(STORAGE_KEY);
    startTransition(() => {
      if (stored) {
        try {
          const parsed = JSON.parse(stored) as StoredState;
          setState({
            habits: habitSort(parsed.habits ?? []),
            gratitudeEntries: parsed.gratitudeEntries ?? [],
            premiumEnabled: parsed.premiumEnabled ?? false,
          });
        } catch {
          setState(initialState);
        }
      } else {
        setState(initialState);
      }
      setIsHydrated(true);
    });
  }, []);

  useEffect(() => {
    if (!isHydrated || typeof window === "undefined") return;
    const payload: StoredState = {
      habits: state.habits.map((habit) => ({
        ...habit,
        log: Object.fromEntries(
          Object.entries(habit.log).filter(([, minutes]) => minutes > 0)
        ),
      })),
      gratitudeEntries: state.gratitudeEntries,
      premiumEnabled: state.premiumEnabled,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }, [state, isHydrated]);

  useEffect(() => {
    if (!isHydrated) return;
    const entry = state.gratitudeEntries.find(
      (item) => item.date === selectedDate
    );
    startTransition(() => {
      setGratitudeDraft(entry?.entry ?? "");
    });
  }, [selectedDate, state.gratitudeEntries, isHydrated]);

  const premiumEnabled = state.premiumEnabled;

  const handleAddHabit = useCallback(() => {
    if (!newHabitName.trim()) return;
    const habit: Habit = {
      id: generateId(),
      name: newHabitName.trim(),
      importance: clampImportance(newHabitImportance),
      createdAt: new Date().toISOString(),
      log: {},
    };
    setState((prev) => ({
      ...prev,
      habits: habitSort([...prev.habits, habit]),
    }));
    setNewHabitName("");
    setNewHabitImportance(3);
  }, [newHabitImportance, newHabitName]);

  const handleRemoveHabit = useCallback((habitId: string) => {
    setState((prev) => ({
      ...prev,
      habits: prev.habits.filter((habit) => habit.id !== habitId),
    }));
  }, []);

  const handleHabitImportanceChange = useCallback((habitId: string, value: number) => {
    setState((prev) => ({
      ...prev,
      habits: habitSort(
        prev.habits.map((habit) =>
          habit.id === habitId
            ? { ...habit, importance: clampImportance(value) }
            : habit
        )
      ),
    }));
  }, []);

  const handleHabitMinutesChange = useCallback(
    (habitId: string, rawValue: string) => {
      setState((prev) => ({
        ...prev,
        habits: prev.habits.map((habit) => {
          if (habit.id !== habitId) return habit;
          const nextLog = { ...habit.log };
          if (!rawValue) {
            delete nextLog[selectedDate];
            return { ...habit, log: nextLog };
          }
          const parsed = Number(rawValue);
          if (Number.isNaN(parsed) || parsed < 0) {
            return habit;
          }
          nextLog[selectedDate] = Math.round(parsed);
          return { ...habit, log: nextLog };
        }),
      }));
    },
    [selectedDate]
  );

  const currentPrompt = useMemo(() => {
    const existing = state.gratitudeEntries.find(
      (entry) => entry.date === selectedDate
    );
    if (existing) return existing.prompt;
    const index = seededPromptIndex(selectedDate);
    return GRATITUDE_PROMPTS[index];
  }, [selectedDate, state.gratitudeEntries]);

  const handleSaveGratitude = useCallback(() => {
    const trimmed = gratitudeDraft.trim();
    if (!trimmed) {
      setState((prev) => ({
        ...prev,
        gratitudeEntries: prev.gratitudeEntries.filter(
          (entry) => entry.date !== selectedDate
        ),
      }));
      return;
    }

    setState((prev) => {
      const existing = prev.gratitudeEntries.find(
        (entry) => entry.date === selectedDate
      );
      if (existing) {
        return {
          ...prev,
          gratitudeEntries: prev.gratitudeEntries.map((entry) =>
            entry.date === selectedDate
              ? { ...entry, entry: trimmed }
              : entry
          ),
        };
      }
      const newEntry: GratitudeEntry = {
        date: selectedDate,
        prompt: currentPrompt,
        entry: trimmed,
        createdAt: new Date().toISOString(),
      };
      return {
        ...prev,
        gratitudeEntries: [...prev.gratitudeEntries, newEntry].sort(
          (a, b) => (a.date < b.date ? 1 : -1)
        ),
      };
    });
  }, [currentPrompt, gratitudeDraft, selectedDate]);

  const handleTogglePremium = useCallback(() => {
    setState((prev) => ({
      ...prev,
      premiumEnabled: !prev.premiumEnabled,
    }));
  }, []);

  const handleEvaluation = useCallback(() => {
    const reference = parseDateKey(selectedDate);
    const report = calculateReport(state.habits, "weekly", reference);

    const totalTracked = report.reduce((sum, row) => sum + row.totalMinutes, 0);
    const averageAdherence =
      report.length > 0
        ? Math.round(
            report.reduce((sum, row) => sum + row.adherence, 0) / report.length
          )
        : 0;

    const highlight = report
      .filter((row) => row.totalMinutes > 0)
      .sort((a, b) => b.totalMinutes - a.totalMinutes)[0];

    const lagging = report
      .filter((row) => row.totalMinutes > 0)
      .sort((a, b) => a.adherence - b.adherence || a.totalMinutes - b.totalMinutes)[0];

    const suggestions: string[] = [];
    if (totalTracked < 60) {
      suggestions.push(
        "Consider blocking a dedicated focus window to boost your habit streaks."
      );
    }
    if (averageAdherence < 60) {
      suggestions.push(
        "Try pairing habits with existing routines to close the adherence gap."
      );
    }
    if (!highlight) {
      suggestions.push(
        "Log a few sessions to help the assistant surface more tailored feedback."
      );
    } else {
      suggestions.push(
        `${highlight.habitName} is your strongest habit this week—keep reinforcing what makes it work.`
      );
    }
    if (lagging && lagging !== highlight) {
      suggestions.push(
        `${lagging.habitName} could use attention. Schedule it earlier in the day or tie it to a trigger.`
      );
    }

    const narrative = [
      `You logged ${minutesToHours(totalTracked)} across all habits this past week.`,
      `Average adherence sits at ${averageAdherence}%, showing ${averageAdherence >= 75 ? "solid consistency" : "room for stronger routines"}.`,
      suggestions.join(" "),
    ]
      .filter(Boolean)
      .join(" ");

    setPremiumEvaluation(narrative);
  }, [selectedDate, state.habits]);

  const habitReport = useMemo(() => {
    const reference = parseDateKey(selectedDate);
    return {
      weekly: calculateReport(state.habits, "weekly", reference),
      monthly: calculateReport(state.habits, "monthly", reference),
      yearly: calculateReport(state.habits, "yearly", reference),
    };
  }, [selectedDate, state.habits]);

  const gratitudeHistory = useMemo(
    () =>
      [...state.gratitudeEntries].sort((a, b) =>
        a.date < b.date ? 1 : -1
      ),
    [state.gratitudeEntries]
  );

  const selectedSummary = useMemo(
    () => getDailySummary(state.habits, selectedDate),
    [state.habits, selectedDate]
  );

  if (!isHydrated) {
    return (
      <main className={styles.loading}>
        <span>Loading habit tracker…</span>
      </main>
    );
  }

  return (
    <main className={styles.container}>
      <header className={styles.header}>
        <div>
          <h1>Rhythm Habit Tracker</h1>
          <p className={styles.subtitle}>
            Track habits, reflect with gratitude, and unlock AI coaching when you&apos;re ready.
          </p>
        </div>
        <div className={styles.headerControls}>
          <label className={styles.premiumToggle}>
            <input
              type="checkbox"
              checked={premiumEnabled}
              onChange={handleTogglePremium}
            />
            <span>Premium insights</span>
          </label>
          <div className={styles.datePicker}>
            <span>Focus date</span>
            <input
              type="date"
              value={selectedDate}
              onChange={(event) => setSelectedDate(event.target.value)}
            />
          </div>
          <div className={styles.summaryChip}>
            <span>Logged today</span>
            <strong>{minutesToHours(selectedSummary.totalMinutes)}</strong>
          </div>
        </div>
      </header>

      <section className={styles.panel}>
        <h2>Habits</h2>
        <div className={styles.addHabit}>
          <div className={styles.fieldGroup}>
            <label htmlFor="habit-name">Habit name</label>
            <input
              id="habit-name"
              placeholder="e.g. Morning workout"
              value={newHabitName}
              onChange={(event) => setNewHabitName(event.target.value)}
            />
          </div>
          <div className={styles.fieldGroup}>
            <label htmlFor="habit-importance">Importance (1-5)</label>
            <input
              id="habit-importance"
              type="number"
              min={1}
              max={5}
              value={newHabitImportance}
              onChange={(event) => {
                const nextValue = Number(event.target.value);
                setNewHabitImportance(
                  Number.isNaN(nextValue) ? 3 : nextValue
                );
              }}
            />
          </div>
          <button type="button" onClick={handleAddHabit}>
            Add habit
          </button>
        </div>

        {state.habits.length === 0 ? (
          <p className={styles.emptyState}>
            Add your first habit to start tracking progress.
          </p>
        ) : (
          <div className={styles.habitList}>
            {state.habits.map((habit) => {
              const logged = habit.log[selectedDate] ?? "";
              return (
                <article key={habit.id} className={styles.habitCard}>
                  <div className={styles.habitHeader}>
                    <div>
                      <h3>{habit.name}</h3>
                      <p className={styles.habitMeta}>
                        Priority {habit.importance} · Started{" "}
                        {new Date(habit.createdAt).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </p>
                    </div>
                    <button
                      type="button"
                      className={styles.deleteButton}
                      onClick={() => handleRemoveHabit(habit.id)}
                    >
                      Remove
                    </button>
                  </div>
                  <div className={styles.habitGrid}>
                    <div className={styles.fieldGroup}>
                      <label>Importance</label>
                      <select
                        value={habit.importance}
                        onChange={(event) =>
                          handleHabitImportanceChange(
                            habit.id,
                            Number(event.target.value)
                          )
                        }
                      >
                        {[1, 2, 3, 4, 5].map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className={styles.fieldGroup}>
                      <label>Minutes today</label>
                      <input
                        type="number"
                        min={0}
                        value={logged}
                        onChange={(event) =>
                          handleHabitMinutesChange(habit.id, event.target.value)
                        }
                      />
                    </div>
                  </div>
                  <div className={styles.habitHistory}>
                    <strong>Recent sessions</strong>
                    <ul>
                      {Object.entries(habit.log)
                        .sort(([a], [b]) => (a < b ? 1 : -1))
                        .slice(0, 5)
                        .map(([dateKey, minutes]) => (
                          <li key={dateKey}>
                            <span>{toDisplayDate(dateKey)}</span>
                            <span>{minutesToHours(minutes)}</span>
                          </li>
                        ))}
                      {Object.keys(habit.log).length === 0 && (
                        <li className={styles.muted}>No sessions yet.</li>
                      )}
                    </ul>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

  <section className={styles.panel}>
        <h2>Reports</h2>
        <div className={styles.reportGrid}>
          {(["weekly", "monthly", "yearly"] as ReportRange[]).map((range) => (
            <div key={range} className={styles.reportCard}>
              <header>
                <h3>{REPORT_LABELS[range]}</h3>
              </header>
              {habitReport[range].length === 0 ? (
                <p className={styles.muted}>No habits to report yet.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Habit</th>
                      <th>Total</th>
                      <th>Avg</th>
                      <th>Adherence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {habitReport[range].map((row) => (
                      <tr key={row.habitId}>
                        <td>{row.habitName}</td>
                        <td>{minutesToHours(row.totalMinutes)}</td>
                        <td>
                          {row.averageMinutes > 0
                            ? minutesToHours(Math.round(row.averageMinutes))
                            : "—"}
                        </td>
                        <td>{row.adherence}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className={styles.panel}>
        <h2>Gratitude journal</h2>
        <div className={styles.promptCard}>
          <h3>Daily prompt</h3>
          <p>{currentPrompt}</p>
          <textarea
            value={gratitudeDraft}
            onChange={(event) => setGratitudeDraft(event.target.value)}
            placeholder="Write your reflection here..."
            rows={4}
          />
          <div className={styles.promptActions}>
            <button type="button" onClick={handleSaveGratitude}>
              Save gratitude
            </button>
          </div>
        </div>
        <div className={styles.historyCard}>
          <h3>History</h3>
          {gratitudeHistory.length === 0 ? (
            <p className={styles.muted}>
              Capture your first gratitude entry to see your reflections here.
            </p>
          ) : (
            <ul className={styles.gratitudeHistoryList}>
              {gratitudeHistory.slice(0, 15).map((entry) => (
                <li key={entry.date}>
                  <header>
                    <span>{toDisplayDate(entry.date)}</span>
                    <span className={styles.muted}>{entry.prompt}</span>
                  </header>
                  <p>{entry.entry}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {premiumEnabled && (
        <section className={styles.panel}>
          <h2>AI evaluation</h2>
          <div className={styles.aiCard}>
            <p className={styles.muted}>
              Weekly coaching based on your logged habits. Fine-tuned to spot momentum and friction.
            </p>
            <button
              type="button"
              className={styles.evaluationButton}
              onClick={handleEvaluation}
            >
              Generate insights
            </button>
            {premiumEvaluation && (
              <div className={styles.evaluationResult}>
                <p>{premiumEvaluation}</p>
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
