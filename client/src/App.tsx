import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, fileToBase64 } from "@hatch/space-sdk/client";
import { PdfViewer } from "@hatch/space-sdk/pdf";
import {
Bar,
BarChart,
Cell,
ResponsiveContainer,
Tooltip,
XAxis,
} from "recharts";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type FoodEntry = ApiResponse<typeof api, "listFoodEntries">["entries"][number];
type StepEntry = ApiResponse<typeof api, "listStepEntries">["entries"][number];
type FoodEstimate = NonNullable<
  ApiResponse<typeof api, "estimateFoodFromPhoto">["estimate"]
>;
type Meal = FoodEntry["meal"];
type LabReport = ApiResponse<typeof api, "listLabReports">["reports"][number];
type MealPlan = ApiResponse<typeof api, "listMealPlans">["plans"][number];
type DietPreference = "veg" | "nonveg";

const MEALS: { value: Meal; label: string }[] = [
  { value: "breakfast", label: "Breakfast" },
  { value: "lunch", label: "Lunch" },
  { value: "dinner", label: "Dinner" },
  { value: "snack", label: "Snack" },
];

function mealLabel(meal: Meal): string {
  return MEALS.find((m) => m.value === meal)?.label ?? meal;
}

function toKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseKey(key: string): Date {
  return new Date(`${key}T00:00:00`);
}

function shiftKey(key: string, delta: number): string {
  const d = parseKey(key);
  d.setDate(d.getDate() + delta);
  return toKey(d);
}

function prettyDate(key: string, todayKey: string): string {
  if (key === todayKey) return "Today";
  if (key === shiftKey(todayKey, -1)) return "Yesterday";
  if (key === shiftKey(todayKey, 1)) return "Tomorrow";
  return parseKey(key).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function fullDate(key: string): string {
  return parseKey(key).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

function fmt(n: number): string {
  return n.toLocaleString();
}

function fmtG(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function parseMacro(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isNaN(n) || n < 0 ? null : n;
}

function macroSummary(e: {
  proteinG: number | null;
  carbsG: number | null;
  sugarG: number | null;
  fiberG: number | null;
  saturatedFatG: number | null;
  unsaturatedFatG: number | null;
  sodiumMg: number | null;
}): string | null {
  const parts: string[] = [];
  if (e.proteinG != null) parts.push(`Protein ${fmtG(e.proteinG)}g`);
  if (e.carbsG != null) parts.push(`Carbs ${fmtG(e.carbsG)}g`);
  if (e.sugarG != null) parts.push(`Sugar ${fmtG(e.sugarG)}g`);
  if (e.fiberG != null) parts.push(`Fiber ${fmtG(e.fiberG)}g`);
  if (e.saturatedFatG != null) parts.push(`Sat fat ${fmtG(e.saturatedFatG)}g`);
  if (e.unsaturatedFatG != null)
    parts.push(`Unsat fat ${fmtG(e.unsaturatedFatG)}g`);
  if (e.sodiumMg != null) parts.push(`Sodium ${fmt(Math.round(e.sodiumMg))}mg`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function FoodThumb({ entryId, name }: { entryId: number; name: string }) {
  const q = useQuery({
    queryKey: ["food-image", entryId],
    queryFn: () => api.getFoodImageUrl({ id: entryId }),
  });
  if (!q.data?.url) return null;
  return (
    <img
      src={q.data.url}
      alt={`Photo of ${name}`}
      className="h-12 w-12 shrink-0 rounded-lg object-cover"
    />
  );
}

function CalorieRing({
  consumed,
  goal,
}: {
  consumed: number;
  goal: number;
}) {
  const r = 62;
  const c = 2 * Math.PI * r;
  const pct = goal > 0 ? Math.min(1, consumed / goal) : 0;
  const over = consumed > goal;
  const remaining = goal - consumed;
  return (
    <div className="relative h-40 w-40 shrink-0" role="img" aria-label={`${consumed} of ${goal} calories`}>
      <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90">
        <circle
          cx="80"
          cy="80"
          r={r}
          fill="none"
          stroke="var(--surface-alt)"
          strokeWidth="14"
        />
        <circle
          cx="80"
          cy="80"
          r={r}
          fill="none"
          stroke={over ? "var(--warn)" : "var(--accent-bright)"}
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-display text-3xl font-extrabold text-[var(--text)]">
          {fmt(Math.abs(remaining))}
        </span>
        <span className="text-xs font-medium text-[var(--dim)]">
          {over ? "kcal over" : "kcal left"}
        </span>
        <span className="mt-1 text-xs text-[var(--dim)]">
          {fmt(consumed)} / {fmt(goal)}
        </span>
      </div>
    </div>
  );
}

function flagBadge(flag: LabReport["markers"][number]["flag"]) {
  if (flag === "high")
    return (
      <span className="rounded-full bg-[var(--warn)] px-2 py-0.5 text-[11px] font-bold text-white">
        High
      </span>
    );
  if (flag === "low")
    return (
      <span className="rounded-full bg-[var(--warn)] px-2 py-0.5 text-[11px] font-bold text-white">
        Low
      </span>
    );
  if (flag === "normal")
    return (
      <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
        In range
      </span>
    );
  return (
    <span className="rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-[11px] font-medium text-[var(--dim)]">
      —
    </span>
  );
}

function LabFileView({ reportId, mimeType, title }: { reportId: number; mimeType: string | null; title: string }) {
  const q = useQuery({
    queryKey: ["lab-file", reportId],
    queryFn: () => api.getLabReportFileUrl({ id: reportId }),
  });
  if (q.isPending) return <p className="mt-3 text-sm text-[var(--dim)]">Loading file…</p>;
  if (!q.data?.url) return null;
  if (mimeType === "application/pdf") {
    return (
      <div className="mt-3 overflow-hidden rounded-xl border border-[var(--border)]">
        <PdfViewer src={q.data.url} ariaLabel={`Lab report file: ${title}`} />
      </div>
    );
  }
  return (
    <img
      src={q.data.url}
      alt={`Uploaded lab report: ${title}`}
      className="mt-3 max-h-64 w-full rounded-xl object-contain bg-[var(--surface-alt)]"
    />
  );
}

function MealPlanView({
  plan,
  onLogMeal,
  loggingKey,
}: {
  plan: MealPlan;
  onLogMeal: (name: string, calories: number, meal: Meal, key: string) => void;
  loggingKey: string | null;
}) {
  const [openDay, setOpenDay] = useState(0);
  const content = plan.plan;
  if (!content) {
    return <p className="mt-2 text-sm text-[var(--dim)]">This plan's details couldn't be loaded.</p>;
  }
  const t = content.dailyTargets;
  const targets: { label: string; value: string }[] = [];
  if (t.calories != null) targets.push({ label: "Calories", value: `${fmt(Math.round(t.calories))} kcal` });
  if (t.proteinG != null) targets.push({ label: "Protein", value: `${fmtG(t.proteinG)} g` });
  if (t.carbsG != null) targets.push({ label: "Carbs", value: `${fmtG(t.carbsG)} g` });
  if (t.fiberG != null) targets.push({ label: "Fiber", value: `${fmtG(t.fiberG)} g` });
  if (t.saturatedFatMaxG != null) targets.push({ label: "Sat fat max", value: `${fmtG(t.saturatedFatMaxG)} g` });
  if (t.sodiumMg != null) targets.push({ label: "Sodium max", value: `${fmt(Math.round(t.sodiumMg))} mg` });
  const mealRows: { key: Meal; label: string }[] = [
    { key: "breakfast", label: "Breakfast" },
    { key: "lunch", label: "Lunch" },
    { key: "dinner", label: "Dinner" },
    { key: "snack", label: "Snack" },
  ];
  return (
    <div className="mt-3">
      <p className="text-sm text-[var(--text)]">{content.summary}</p>
      {targets.length > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {targets.map((x) => (
            <div key={x.label} className="rounded-xl bg-[var(--surface-alt)] px-2 py-2 text-center">
              <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--dim)]">{x.label}</p>
              <p className="font-display text-sm font-bold text-[var(--text)]">{x.value}</p>
            </div>
          ))}
        </div>
      )}
      {content.focusAreas.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
            Built around your labs
          </p>
          <ul className="mt-1 list-disc pl-5 text-sm text-[var(--text)]">
            {content.focusAreas.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-4 space-y-2">
        {content.days.map((d, i) => (
          <div key={d.dayLabel} className="rounded-2xl border border-[var(--border)]">
            <button
              type="button"
              aria-expanded={openDay === i}
              aria-label={`${d.dayLabel}, ${fmt(d.totalCalories)} calories — ${openDay === i ? "collapse" : "expand"}`}
              onClick={() => setOpenDay(openDay === i ? -1 : i)}
              className="flex w-full items-center justify-between px-3 py-2.5 text-left"
            >
              <span className="font-display text-sm font-bold text-[var(--text)]">{d.dayLabel}</span>
              <span className="text-sm text-[var(--dim)]">
                {fmt(d.totalCalories)} kcal {openDay === i ? "▾" : "▸"}
              </span>
            </button>
            {openDay === i && (
              <div className="border-t border-[var(--border)] px-3 py-2">
                {mealRows.map((r) => {
                  const item = d[r.key];
                  const key = `${plan.id}-${i}-${r.key}`;
                  return (
                    <div key={r.key} className="flex items-start gap-2 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[var(--text)]">
                          <span className="text-[var(--dim)]">{r.label}: </span>
                          {item.name}
                          <span className="ml-1 text-xs font-medium text-[var(--dim)]">
                            {fmt(item.calories)} kcal
                          </span>
                        </p>
                        <p className="text-sm text-[var(--dim)]">{item.description}</p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Log ${item.name} to the selected day as ${r.label}`}
                        disabled={loggingKey != null}
                        onClick={() => onLogMeal(item.name, Math.round(item.calories), r.key, key)}
                        className="shrink-0 rounded-lg bg-[var(--surface-alt)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)] disabled:opacity-50"
                      >
                        {loggingKey === key ? "Logging…" : "Log this"}
                      </button>
                    </div>
                  );
                })}
                {d.focusNote && (
                  <p className="pb-2 text-xs italic text-[var(--dim)]">{d.focusNote}</p>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {content.groceryList.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
            Week's shopping list
          </p>
          <p className="mt-1 text-sm text-[var(--text)]">{content.groceryList.join(" · ")}</p>
        </div>
      )}
      {content.lifestyleTips.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
            Alongside the food
          </p>
          <ul className="mt-1 list-disc pl-5 text-sm text-[var(--text)]">
            {content.lifestyleTips.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </div>
      )}
      {content.cautions.length > 0 && (
        <p className="mt-3 rounded-xl bg-[var(--surface-alt)] px-3 py-2 text-xs text-[var(--dim)]">
          {content.cautions.join(" ")}
        </p>
      )}
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const todayKey = toKey(new Date());
  const [date, setDate] = useState(todayKey);
  const [chartMode, setChartMode] = useState<"calories" | "steps">("calories");

  // Food form state
  const [foodName, setFoodName] = useState("");
  const [foodCalories, setFoodCalories] = useState("");
  const [foodMeal, setFoodMeal] = useState<Meal>("lunch");
  const [foodNote, setFoodNote] = useState("");
  const [editingFoodId, setEditingFoodId] = useState<number | null>(null);
  const [foodError, setFoodError] = useState<string | null>(null);

  // Macro form state (strings; blank means not tracked for this entry)
  const [mProtein, setMProtein] = useState("");
  const [mCarbs, setMCarbs] = useState("");
  const [mSugar, setMSugar] = useState("");
  const [mFiber, setMFiber] = useState("");
  const [mSatFat, setMSatFat] = useState("");
  const [mUnsatFat, setMUnsatFat] = useState("");
  const [mSodium, setMSodium] = useState("");
  const [showMacros, setShowMacros] = useState(false);

  // Photo / text estimate state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [pendingImageKey, setPendingImageKey] = useState<string | null>(null);
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  const [photoHint, setPhotoHint] = useState("");
  const [mealText, setMealText] = useState("");
  const [mealTextError, setMealTextError] = useState<string | null>(null);
  const [estimateDetails, setEstimateDetails] = useState<string | null>(null);
  const [estimateAssumptions, setEstimateAssumptions] = useState<string[]>([]);

  // Steps form state
  const [stepsInput, setStepsInput] = useState("");
  const [stepsSource, setStepsSource] = useState("");
  const [stepsError, setStepsError] = useState<string | null>(null);

  // Lab reports & meal plan state
  const labFileInputRef = useRef<HTMLInputElement>(null);
  const [labError, setLabError] = useState<string | null>(null);
  const [labNote, setLabNote] = useState<string | null>(null);
  const [labText, setLabText] = useState("");
  const [showLabFileId, setShowLabFileId] = useState<number | null>(null);
  const [rereadingId, setRereadingId] = useState<number | null>(null);
  const [selectedLabId, setSelectedLabId] = useState<number | null>(null);
  const [dietPref, setDietPref] = useState<DietPreference | null>(null);
  const [planNotes, setPlanNotes] = useState("");
  const [planError, setPlanError] = useState<string | null>(null);
  const [openPlanId, setOpenPlanId] = useState<number | null>(null);
  const [loggingKey, setLoggingKey] = useState<string | null>(null);
  const [logPlanNote, setLogPlanNote] = useState<string | null>(null);

  // Goals form state
  const [goalDraft, setGoalDraft] = useState<{ cal: string; steps: string } | null>(null);
  const [goalSaved, setGoalSaved] = useState(false);
  const [goalError, setGoalError] = useState<string | null>(null);

  const goalsQuery = useQuery({
    queryKey: ["goals"],
    queryFn: () => api.getGoals({}),
  });
  const calorieGoal = goalsQuery.data?.calorieGoal ?? 2000;
  const stepGoal = goalsQuery.data?.stepGoal ?? 10000;

  const foodQuery = useQuery({
    queryKey: ["food", date],
    queryFn: () => api.listFoodEntries({ date }),
  });
  const stepsQuery = useQuery({
    queryKey: ["steps", date],
    queryFn: () => api.listStepEntries({ date }),
  });
  const historySince = shiftKey(todayKey, -29);
  const historyQuery = useQuery({
    queryKey: ["history", historySince],
    queryFn: () => api.getHistory({ since: historySince }),
  });
  const labsQuery = useQuery({
    queryKey: ["lab-reports"],
    queryFn: () => api.listLabReports({}),
  });
  const plansQuery = useQuery({
    queryKey: ["meal-plans"],
    queryFn: () => api.listMealPlans({}),
  });
  const labReports = labsQuery.data?.reports ?? [];
  const mealPlans = plansQuery.data?.plans ?? [];
  const activeLabId =
    selectedLabId != null && labReports.some((r) => r.id === selectedLabId)
      ? selectedLabId
      : (labReports[0]?.id ?? null);
  const activeLab = labReports.find((r) => r.id === activeLabId) ?? null;

  const foodEntries = foodQuery.data?.entries ?? [];
  const stepEntries = stepsQuery.data?.entries ?? [];
  const totalCalories = foodEntries.reduce((s, e) => s + e.calories, 0);
  const totalSteps = stepEntries.reduce((s, e) => s + e.steps, 0);
  const sumMacro = (pick: (e: FoodEntry) => number | null) =>
    foodEntries.reduce((s, e) => s + (pick(e) ?? 0), 0);
  const hasMacro = (pick: (e: FoodEntry) => number | null) =>
    foodEntries.some((e) => pick(e) != null);
  const dayProtein = sumMacro((e) => e.proteinG);
  const dayCarbs = sumMacro((e) => e.carbsG);
  const daySugar = sumMacro((e) => e.sugarG);
  const dayFiber = sumMacro((e) => e.fiberG);
  const daySatFat = sumMacro((e) => e.saturatedFatG);
  const dayUnsatFat = sumMacro((e) => e.unsaturatedFatG);
  const daySodium = sumMacro((e) => e.sodiumMg);
  const anyMacros =
    hasMacro((e) => e.proteinG) ||
    hasMacro((e) => e.carbsG) ||
    hasMacro((e) => e.saturatedFatG) ||
    hasMacro((e) => e.unsaturatedFatG);
  const stepPct = stepGoal > 0 ? Math.min(1, totalSteps / stepGoal) : 0;

  const invalidate = () => {
    void queryClient.invalidateQueries();
  };

  function macroPayload() {
    return {
      proteinG: parseMacro(mProtein),
      carbsG: parseMacro(mCarbs),
      sugarG: parseMacro(mSugar),
      fiberG: parseMacro(mFiber),
      saturatedFatG: parseMacro(mSatFat),
      unsaturatedFatG: parseMacro(mUnsatFat),
      sodiumMg: parseMacro(mSodium),
    };
  }

  function clearFoodForm() {
    setFoodName("");
    setFoodCalories("");
    setFoodNote("");
    setMProtein("");
    setMCarbs("");
    setMSugar("");
    setMFiber("");
    setMSatFat("");
    setMUnsatFat("");
    setMSodium("");
    setShowMacros(false);
    setPhotoPreview(null);
    setPendingImageKey(null);
    setPhotoNote(null);
    setPhotoHint("");
    setMealText("");
    setMealTextError(null);
    setEstimateDetails(null);
    setEstimateAssumptions([]);
    setEditingFoodId(null);
    setFoodError(null);
  }

  function applyEstimate(est: FoodEstimate) {
    setFoodName(est.name);
    setFoodCalories(String(Math.round(est.calories)));
    if (est.proteinG != null) setMProtein(fmtG(est.proteinG));
    if (est.carbsG != null) setMCarbs(fmtG(est.carbsG));
    if (est.sugarG != null) setMSugar(fmtG(est.sugarG));
    if (est.fiberG != null) setMFiber(fmtG(est.fiberG));
    if (est.saturatedFatG != null) setMSatFat(fmtG(est.saturatedFatG));
    if (est.unsaturatedFatG != null) setMUnsatFat(fmtG(est.unsaturatedFatG));
    if (est.sodiumMg != null) setMSodium(String(Math.round(est.sodiumMg)));
    setShowMacros(true);
    setEstimateDetails(est.details);
    setEstimateAssumptions(est.assumptions);
    setPhotoNote(
      `Estimated — check the breakdown below and adjust anything that looks off, then add it. ${est.heartNote}`,
    );
    setFoodError(null);
  }

  const addFood = useMutation({
    mutationFn: async () => {
      if (editingFoodId != null) {
        return await api.updateFoodEntry({
          id: editingFoodId,
          name: foodName.trim(),
          calories: Number(foodCalories),
          meal: foodMeal,
          note: foodNote.trim() ? foodNote.trim() : null,
          ...macroPayload(),
        });
      }
      return await api.addFoodEntry({
        date,
        name: foodName.trim(),
        calories: Number(foodCalories),
        meal: foodMeal,
        note: foodNote.trim() ? foodNote.trim() : undefined,
        imageBlobKey: pendingImageKey ?? undefined,
        ...macroPayload(),
      });
    },
    onSuccess: () => {
      clearFoodForm();
      invalidate();
    },
    onError: (error) => setFoodError(error.message),
  });

  const estimatePhoto = useMutation({
    mutationFn: (payload: {
      dataBase64: string;
      mimeType: string;
      hint?: string;
    }) => api.estimateFoodFromPhoto(payload),
    onSuccess: (data) => {
      if (data.error || !data.estimate) {
        setPhotoNote(
          data.error ?? "Couldn't read that photo. Try another one.",
        );
        setPhotoPreview(null);
        return;
      }
      setPendingImageKey(data.imageBlobKey);
      applyEstimate(data.estimate);
    },
    onError: (error) => setPhotoNote(error.message),
  });

  const estimateText = useMutation({
    mutationFn: (description: string) =>
      api.estimateFoodFromText({ description }),
    onSuccess: (data) => {
      if (data.error || !data.estimate) {
        setMealTextError(
          data.error ?? "Couldn't estimate that meal. Try rewording it.",
        );
        return;
      }
      applyEstimate(data.estimate);
    },
    onError: (error) => setMealTextError(error.message),
  });

  function submitMealText() {
    const description = mealText.trim();
    if (!description) {
      setMealTextError("Describe the meal first — what was in it, and roughly how much.");
      return;
    }
    setMealTextError(null);
    estimateText.mutate(description);
  }

  async function onPhotoPicked(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoNote(null);
    setEstimateDetails(null);
    setEstimateAssumptions([]);
    setPhotoPreview(URL.createObjectURL(file));
    try {
      const { dataBase64, mimeType } = await fileToBase64(file);
      estimatePhoto.mutate({
        dataBase64,
        mimeType,
        hint: photoHint.trim() ? photoHint.trim() : undefined,
      });
    } catch {
      setPhotoNote("Couldn't read that file. Try a JPEG or PNG.");
      setPhotoPreview(null);
    }
  }

  const deleteFood = useMutation({
    mutationFn: (id: number) => api.deleteFoodEntry({ id }),
    onSuccess: invalidate,
  });

  const duplicateFood = useMutation({
    mutationFn: (id: number) => api.duplicateFoodEntry({ id, date }),
    onSuccess: invalidate,
    onError: (error) => setFoodError(error.message),
  });

  const addSteps = useMutation({
    mutationFn: (payload: { steps: number; source?: string }) =>
      api.addStepEntry({ date, steps: payload.steps, source: payload.source }),
    onSuccess: () => {
      setStepsInput("");
      setStepsSource("");
      setStepsError(null);
      invalidate();
    },
    onError: (error) => setStepsError(error.message),
  });

  const deleteSteps = useMutation({
    mutationFn: (id: number) => api.deleteStepEntry({ id }),
    onSuccess: invalidate,
  });

  const saveGoals = useMutation({
    mutationFn: (payload: { calorieGoal: number; stepGoal: number }) =>
      api.updateGoals(payload),
    onSuccess: () => {
      setGoalDraft(null);
      setGoalError(null);
      setGoalSaved(true);
      invalidate();
      window.setTimeout(() => setGoalSaved(false), 2500);
    },
    onError: (error) => setGoalError(error.message),
  });

  const uploadLab = useMutation({
    mutationFn: (payload: { dataBase64: string; mimeType: string; fileName?: string }) =>
      api.uploadLabReport(payload),
    onSuccess: (data) => {
      if (data.error || !data.report) {
        setLabError(data.error ?? "Couldn't read that file. Try another one.");
        return;
      }
      setLabError(null);
      setSelectedLabId(data.report.id);
      setDietPref(null);
      setPlanError(null);
      setLabNote(
        data.report.markers.length > 0
          ? `Read ${data.report.markers.length} results from "${data.report.title}". Review them below, then choose veg or non-veg to build your meal plan.`
          : `"${data.report.title}" is saved. Its results couldn't be read from the file itself — add them with a screenshot or the paste option below, then choose veg or non-veg to build your meal plan.`,
      );
      invalidate();
    },
    onError: (error) => setLabError(error.message),
  });

  const createLabFromText = useMutation({
    mutationFn: (text: string) => api.createLabReportFromText({ text }),
    onSuccess: (data) => {
      if (data.error || !data.report) {
        setLabError(data.error ?? "Couldn't read those results. Try again with test names and values.");
        return;
      }
      setLabError(null);
      setLabText("");
      setSelectedLabId(data.report.id);
      setDietPref(null);
      setPlanError(null);
      setLabNote(
        `Saved "${data.report.title}" with ${data.report.markers.length} results. Now choose veg or non-veg below to build your meal plan.`,
      );
      invalidate();
    },
    onError: (error) => setLabError(error.message),
  });

  const deleteLab = useMutation({
    mutationFn: (id: number) => api.deleteLabReport({ id }),
    onSuccess: invalidate,
  });

  const rereadPdf = useMutation({
    mutationFn: async (report: LabReport) => {
      const { url } = await api.getLabReportFileUrl({ id: report.id });
      if (!url) throw new Error("Couldn't load the stored PDF. Try uploading it again.");
      const res = await fetch(url);
      if (!res.ok) throw new Error("Couldn't load the stored PDF. Try uploading it again.");
      const blob = await res.blob();
      const file = new File([blob], report.fileName ?? "lab-report.pdf", {
        type: "application/pdf",
      });
      const { dataBase64 } = await fileToBase64(file);
      return api.rereadLabReportPdf({ id: report.id, dataBase64 });
    },
    onSuccess: (data) => {
      if (data.error || !data.report) {
        setLabError(data.error ?? "Couldn't read that PDF. Try uploading it again.");
        return;
      }
      setLabError(null);
      setSelectedLabId(data.report.id);
      setPlanError(null);
      setLabNote(
        `Read ${data.report.markers.length} results from "${data.report.title}". Review the good and the needs-attention summary below, then choose veg or non-veg to build your meal plan.`,
      );
      invalidate();
    },
    onError: (error) => setLabError(error.message),
    onSettled: () => setRereadingId(null),
  });

  const generatePlan = useMutation({
    mutationFn: (payload: { labReportId: number; dietPreference: DietPreference; notes?: string }) =>
      api.generateMealPlan(payload),
    onSuccess: (data) => {
      if (data.error || !data.plan) {
        setPlanError(data.error ?? "Couldn't generate a plan this time. Please try again.");
        return;
      }
      setPlanError(null);
      setOpenPlanId(data.plan.id);
      invalidate();
    },
    onError: (error) => setPlanError(error.message),
  });

  const deletePlan = useMutation({
    mutationFn: (id: number) => api.deleteMealPlan({ id }),
    onSuccess: invalidate,
  });

  const logPlanMeal = useMutation({
    mutationFn: async (payload: { name: string; calories: number; meal: Meal }) =>
      await api.addFoodEntry({
        date,
        name: payload.name,
        calories: payload.calories,
        meal: payload.meal,
        note: "From meal plan",
      }),
    onSuccess: (_data, variables) => {
      setLogPlanNote(`Logged "${variables.name}" to ${prettyDate(date, todayKey)}.`);
      invalidate();
    },
    onError: (error) => setLogPlanNote(error.message),
    onSettled: () => setLoggingKey(null),
  });

  async function onLabFilePicked(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setLabError(null);
    setLabNote(null);
    try {
      const { dataBase64, mimeType } = await fileToBase64(file);
      uploadLab.mutate({ dataBase64, mimeType, fileName: file.name });
    } catch {
      setLabError("Couldn't read that file. Try a JPEG, PNG or PDF.");
    }
  }

  function submitLabText() {
    const text = labText.trim();
    if (text.length < 10) {
      setLabError("Paste your key results first — test names with values, e.g. 'LDL 148 mg/dL, ApoB 118, HbA1c 5.9%'.");
      return;
    }
    setLabError(null);
    setLabNote(null);
    createLabFromText.mutate(text);
  }

  function submitGeneratePlan() {
    if (activeLab == null) {
      setPlanError("Upload or paste a lab report first.");
      return;
    }
    if (dietPref == null) {
      setPlanError("Choose veg or non-veg first — the whole plan is built around that choice.");
      return;
    }
    if (activeLab.markers.length === 0) {
      setPlanError("This report has no readable results yet — if it's a PDF, tap \"Read results from this PDF\" on the report above; otherwise add its values first (screenshot or paste), then generate the plan.");
      return;
    }
    setPlanError(null);
    generatePlan.mutate({
      labReportId: activeLab.id,
      dietPreference: dietPref,
      notes: planNotes.trim() ? planNotes.trim() : undefined,
    });
  }

  function submitFood(e: FormEvent) {
    e.preventDefault();
    const cal = Number(foodCalories);
    if (!foodName.trim()) {
      setFoodError("Give the food a name.");
      return;
    }
    if (!foodCalories || Number.isNaN(cal) || cal < 0 || cal > 10000) {
      setFoodError("Enter calories between 0 and 10,000.");
      return;
    }
    addFood.mutate();
  }

  function startEditFood(entry: FoodEntry) {
    setEditingFoodId(entry.id);
    setFoodName(entry.name);
    setFoodCalories(String(entry.calories));
    setFoodMeal(entry.meal);
    setFoodNote(entry.note ?? "");
    setMProtein(entry.proteinG != null ? fmtG(entry.proteinG) : "");
    setMCarbs(entry.carbsG != null ? fmtG(entry.carbsG) : "");
    setMSugar(entry.sugarG != null ? fmtG(entry.sugarG) : "");
    setMFiber(entry.fiberG != null ? fmtG(entry.fiberG) : "");
    setMSatFat(entry.saturatedFatG != null ? fmtG(entry.saturatedFatG) : "");
    setMUnsatFat(
      entry.unsaturatedFatG != null ? fmtG(entry.unsaturatedFatG) : "",
    );
    setMSodium(entry.sodiumMg != null ? String(Math.round(entry.sodiumMg)) : "");
    setShowMacros(
      entry.proteinG != null ||
        entry.carbsG != null ||
        entry.saturatedFatG != null ||
        entry.unsaturatedFatG != null,
    );
    setPhotoPreview(null);
    setPendingImageKey(null);
    setPhotoNote(null);
    setEstimateDetails(null);
    setEstimateAssumptions([]);
    setFoodError(null);
  }

  function cancelEditFood() {
    clearFoodForm();
  }

  function submitSteps(e: FormEvent) {
    e.preventDefault();
    const n = Number(stepsInput);
    if (!stepsInput || Number.isNaN(n) || n < 1 || n > 200000) {
      setStepsError("Enter a step count between 1 and 200,000.");
      return;
    }
    addSteps.mutate({
      steps: n,
      source: stepsSource.trim() ? stepsSource.trim() : undefined,
    });
  }

  // Last 7 days ending today, zero-filled, for the chart.
  const weekData = useMemo(() => {
    const byDate = new Map(
      (historyQuery.data?.days ?? []).map((d) => [d.date, d]),
    );
    const out: { label: string; calories: number; steps: number; key: string }[] = [];
    for (let i = 6; i >= 0; i--) {
      const key = shiftKey(todayKey, -i);
      const row = byDate.get(key);
      out.push({
        key,
        label: parseKey(key).toLocaleDateString(undefined, { weekday: "narrow" }),
        calories: row?.calories ?? 0,
        steps: row?.steps ?? 0,
      });
    }
    return out;
  }, [historyQuery.data, todayKey]);

  const historyDays = (historyQuery.data?.days ?? []).filter(
    (d) => d.date !== date,
  );

  // Heart snapshot: last 7 days of fat/fiber averages and the step streak.
  // The saturated-fat guide is the American Heart Association's ~13 g/day
  // on a 2,000 kcal diet (about 5–6% of calories).
  const SAT_FAT_GUIDE_G = 13;
  const snapshot = useMemo(() => {
    const byDate = new Map(
      (historyQuery.data?.days ?? []).map((d) => [d.date, d]),
    );
    const last7: { key: string; steps: number }[] = [];
    for (let i = 0; i < 7; i++) {
      const key = shiftKey(todayKey, -i);
      last7.push({ key, steps: byDate.get(key)?.steps ?? 0 });
    }
    type HistoryDay = ApiResponse<typeof api, "getHistory">["days"][number];
    const logged = last7
      .map((d) => byDate.get(d.key))
      .filter((d): d is HistoryDay => d != null && d.foodCount > 0);
    const avg = (pick: (d: (typeof logged)[number]) => number) =>
      logged.length > 0
        ? logged.reduce((s, d) => s + pick(d), 0) / logged.length
        : null;
    const avgSteps = Math.round(
      last7.reduce((s, d) => s + d.steps, 0) / 7,
    );
    let streak = 0;
    let cursor = todayKey;
    // Today is still in progress: if the goal isn't met yet, count the
    // streak through yesterday instead of breaking it.
    if ((byDate.get(cursor)?.steps ?? 0) < stepGoal) {
      cursor = shiftKey(cursor, -1);
    }
    while ((byDate.get(cursor)?.steps ?? 0) >= stepGoal && stepGoal > 0) {
      streak += 1;
      cursor = shiftKey(cursor, -1);
    }
    return {
      loggedDays: logged.length,
      avgSatFat: avg((d) => d.saturatedFatG),
      avgUnsatFat: avg((d) => d.unsaturatedFatG),
      avgFiber: avg((d) => d.fiberG),
      daysWithinGuide: logged.filter(
        (d) => d.saturatedFatG <= SAT_FAT_GUIDE_G,
      ).length,
      avgSteps,
      streak,
    };
  }, [historyQuery.data, todayKey, stepGoal]);

  const goalCalValue = goalDraft?.cal ?? String(calorieGoal);
  const goalStepsValue = goalDraft?.steps ?? String(stepGoal);

  const inputCls =
    "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
  const labelCls = "block text-sm font-medium text-[var(--text)] mb-1";

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-2xl px-4 pb-10">
        {/* Date navigation */}
        <div className="flex items-center justify-between pt-4">
          <button
            type="button"
            aria-label="Previous day"
            onClick={() => setDate(shiftKey(date, -1))}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-lg text-[var(--text)] shadow-sm"
          >
            ‹
          </button>
          <div className="text-center">
            <p className="font-display text-lg font-bold text-[var(--text)]">
              {prettyDate(date, todayKey)}
            </p>
            <p className="text-xs text-[var(--dim)]">{fullDate(date)}</p>
          </div>
          <button
            type="button"
            aria-label="Next day"
            onClick={() => setDate(shiftKey(date, 1))}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-lg text-[var(--text)] shadow-sm"
          >
            ›
          </button>
        </div>
        {date !== todayKey && (
          <div className="mt-2 text-center">
            <button
              type="button"
              onClick={() => setDate(todayKey)}
              className="text-sm font-medium text-[var(--accent)] underline"
            >
              Back to today
            </button>
          </div>
        )}

        {/* Hero: today's totals */}
        <section
          aria-label="Daily totals"
          className="mt-5 rounded-3xl bg-[var(--surface)] p-5 shadow-sm"
        >
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:gap-7">
            {goalsQuery.isPending || foodQuery.isPending ? (
              <p className="py-10 text-sm text-[var(--dim)]">Loading…</p>
            ) : (
              <>
                <CalorieRing consumed={totalCalories} goal={calorieGoal} />
                <div className="w-full min-w-0 flex-1">
                  <p className="text-sm font-medium text-[var(--dim)]">Steps</p>
                  <p className="font-display text-4xl font-extrabold text-[var(--text)]">
                    {fmt(totalSteps)}
                    <span className="ml-2 text-base font-semibold text-[var(--dim)]">
                      / {fmt(stepGoal)}
                    </span>
                  </p>
                  <div
                    className="mt-3 h-3 w-full overflow-hidden rounded-full bg-[var(--surface-alt)]"
                    role="progressbar"
                    aria-label="Steps progress"
                    aria-valuenow={totalSteps}
                    aria-valuemax={stepGoal}
                  >
                    <div
                      className="h-full rounded-full bg-[var(--accent)]"
                      style={{ width: `${stepPct * 100}%` }}
                    />
                  </div>
                  <p className="mt-2 text-sm text-[var(--dim)]">
                    {totalSteps >= stepGoal
                      ? "Step goal reached — nice work."
                      : `${fmt(stepGoal - totalSteps)} steps to go.`}
                  </p>
                  <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                    {(["breakfast", "lunch", "dinner"] as Meal[]).map((m) => (
                      <div
                        key={m}
                        className="rounded-xl bg-[var(--surface-alt)] px-1 py-2"
                      >
                        <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--dim)]">
                          {mealLabel(m)}
                        </p>
                        <p className="font-display text-sm font-bold text-[var(--text)]">
                          {fmt(
                            foodEntries
                              .filter((e) => e.meal === m)
                              .reduce((s, e) => s + e.calories, 0),
                          )}{" "}
                          kcal
                        </p>
                      </div>
                    ))}
                  </div>
                  {anyMacros && (
                    <div className="mt-4 w-full">
                      <p className="text-sm font-medium text-[var(--dim)]">
                        Breakdown for the day
                      </p>
                      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {[
                          { label: "Protein", value: `${fmtG(dayProtein)} g`, show: hasMacro((e) => e.proteinG), warn: false },
                          { label: "Carbs", value: `${fmtG(dayCarbs)} g`, show: hasMacro((e) => e.carbsG), warn: false },
                          { label: "Sugar", value: `${fmtG(daySugar)} g`, show: hasMacro((e) => e.sugarG), warn: false },
                          { label: "Fiber", value: `${fmtG(dayFiber)} g`, show: hasMacro((e) => e.fiberG), warn: false },
                          { label: "Saturated fat", value: `${fmtG(daySatFat)} g`, show: hasMacro((e) => e.saturatedFatG), warn: daySatFat > SAT_FAT_GUIDE_G },
                          { label: "Unsaturated fat", value: `${fmtG(dayUnsatFat)} g`, show: hasMacro((e) => e.unsaturatedFatG), warn: false },
                          { label: "Sodium", value: `${fmt(Math.round(daySodium))} mg`, show: hasMacro((e) => e.sodiumMg), warn: false },
                        ]
                          .filter((x) => x.show)
                          .map((x) => (
                            <div
                              key={x.label}
                              className="rounded-xl bg-[var(--surface-alt)] px-2 py-2 text-center"
                            >
                              <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--dim)]">
                                {x.label}
                              </p>
                              <p
                                className={
                                  x.warn
                                    ? "font-display text-sm font-bold text-[var(--warn)]"
                                    : "font-display text-sm font-bold text-[var(--text)]"
                                }
                              >
                                {x.value}
                              </p>
                              {x.warn && (
                                <p className="text-[11px] text-[var(--warn)]">
                                  over the ~13 g guide
                                </p>
                              )}
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </section>

        {/* Log food */}
        <section aria-label="Log food" className="mt-6">
          <h2 className="font-display text-xl font-bold text-[var(--text)]">
            {editingFoodId != null ? "Edit food" : "Log food"}
          </h2>
          <form
            onSubmit={submitFood}
            className="mt-3 rounded-3xl bg-[var(--surface)] p-4 shadow-sm"
          >
            {editingFoodId == null && (
              <div className="mb-4">
                <div className="mb-3">
                  <label htmlFor="photo-hint" className={labelCls}>
                    Anything about this meal?{" "}
                    <span className="font-normal text-[var(--dim)]">
                      (optional — helps the estimate)
                    </span>
                  </label>
                  <input
                    id="photo-hint"
                    aria-label="Note about the meal for the photo estimate"
                    className={inputCls}
                    placeholder="e.g. large portion, cooked in butter, dressing on the side"
                    {...FIELDS.estimateFoodFromPhoto.hint}
                    value={photoHint}
                    onChange={(e) => setPhotoHint(e.target.value)}
                  />
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  aria-label="Food photo"
                  onChange={onPhotoPicked}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={estimatePhoto.isPending}
                  className="w-full rounded-xl border-2 border-dashed border-[var(--border)] px-4 py-3 text-base font-semibold text-[var(--accent)] disabled:opacity-50"
                >
                  {estimatePhoto.isPending
                    ? "Estimating from photo…"
                    : "Add a photo or screenshot to estimate"}
                </button>
                {photoPreview && (
                  <img
                    src={photoPreview}
                    alt="Food you picked to estimate"
                    className="mt-3 max-h-44 w-full rounded-xl object-cover"
                  />
                )}
                {photoNote && (
                  <p className="mt-2 text-sm text-[var(--dim)]">{photoNote}</p>
                )}
                {estimateDetails && (
                  <div className="mt-3 rounded-xl bg-[var(--surface-alt)] px-3 py-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                      What was counted
                    </p>
                    <p className="mt-1 text-sm text-[var(--text)]">
                      {estimateDetails}
                    </p>
                    {estimateAssumptions.length > 0 && (
                      <>
                        <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                          Assumed — correct these above if they're off
                        </p>
                        <ul className="mt-1 list-disc pl-5 text-sm text-[var(--text)]">
                          {estimateAssumptions.map((a) => (
                            <li key={a}>{a}</li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>
                )}
                <div className="mt-4 border-t border-[var(--border)] pt-3">
                  <label htmlFor="meal-text" className={labelCls}>
                    Or describe the meal
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="meal-text"
                      aria-label="Describe the meal to estimate"
                      className={inputCls}
                      placeholder="e.g. 2 rotis, dal, paneer curry in oil"
                      {...FIELDS.estimateFoodFromText.description}
                      value={mealText}
                      onChange={(e) => setMealText(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={submitMealText}
                      disabled={estimateText.isPending}
                      className="shrink-0 rounded-xl bg-[var(--surface-alt)] px-4 py-2 text-sm font-semibold text-[var(--text)] disabled:opacity-50"
                    >
                      {estimateText.isPending ? "Estimating…" : "Estimate"}
                    </button>
                  </div>
                  {mealTextError && (
                    <p className="mt-2 text-sm font-medium text-[var(--warn)]" role="alert">
                      {mealTextError}
                    </p>
                  )}
                </div>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-[1fr_110px]">
              <div>
                <label htmlFor="food-name" className={labelCls}>
                  Food
                </label>
                <input
                  id="food-name"
                  aria-label="Food name"
                  className={inputCls}
                  placeholder="e.g. Grilled chicken bowl"
                  {...FIELDS.addFoodEntry.name}
                  value={foodName}
                  onChange={(e) => setFoodName(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="food-calories" className={labelCls}>
                  Calories
                </label>
                <input
                  id="food-calories"
                  aria-label="Calories"
                  className={inputCls}
                  inputMode="numeric"
                  placeholder="450"
                  {...FIELDS.addFoodEntry.calories}
                  value={foodCalories}
                  onChange={(e) => setFoodCalories(e.target.value)}
                />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Meal">
              {MEALS.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  aria-pressed={foodMeal === m.value}
                  onClick={() => setFoodMeal(m.value)}
                  className={
                    foodMeal === m.value
                      ? "rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
                      : "rounded-full bg-[var(--surface-alt)] px-4 py-2 text-sm font-medium text-[var(--text)]"
                  }
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="mt-3">
              <label htmlFor="food-note" className={labelCls}>
                Note <span className="font-normal text-[var(--dim)]">(optional)</span>
              </label>
              <input
                id="food-note"
                aria-label="Food note"
                className={inputCls}
                placeholder="e.g. homemade, extra rice"
                {...FIELDS.addFoodEntry.note}
                value={foodNote}
                onChange={(e) => setFoodNote(e.target.value)}
              />
            </div>
            <div className="mt-3">
              <button
                type="button"
                aria-expanded={showMacros}
                onClick={() => setShowMacros((v) => !v)}
                className="text-sm font-semibold text-[var(--accent)] underline"
              >
                {showMacros ? "Hide macro breakdown" : "Add macro breakdown"}
              </button>
              {showMacros && (
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {(
                    [
                      { id: "m-protein", label: "Protein (g)", value: mProtein, set: setMProtein, fields: FIELDS.addFoodEntry.proteinG },
                      { id: "m-carbs", label: "Carbs (g)", value: mCarbs, set: setMCarbs, fields: FIELDS.addFoodEntry.carbsG },
                      { id: "m-sugar", label: "Sugar (g)", value: mSugar, set: setMSugar, fields: FIELDS.addFoodEntry.sugarG },
                      { id: "m-fiber", label: "Fiber (g)", value: mFiber, set: setMFiber, fields: FIELDS.addFoodEntry.fiberG },
                      { id: "m-satfat", label: "Saturated fat (g)", value: mSatFat, set: setMSatFat, fields: FIELDS.addFoodEntry.saturatedFatG },
                      { id: "m-unsatfat", label: "Unsaturated fat (g)", value: mUnsatFat, set: setMUnsatFat, fields: FIELDS.addFoodEntry.unsaturatedFatG },
                      { id: "m-sodium", label: "Sodium (mg)", value: mSodium, set: setMSodium, fields: FIELDS.addFoodEntry.sodiumMg },
                    ] as const
                  ).map((f) => (
                    <div key={f.id}>
                      <label htmlFor={f.id} className={labelCls}>
                        {f.label}
                      </label>
                      <input
                        id={f.id}
                        aria-label={f.label}
                        className={inputCls}
                        inputMode="decimal"
                        placeholder="—"
                        {...f.fields}
                        value={f.value}
                        onChange={(e) => f.set(e.target.value)}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
            {foodError && (
              <p className="mt-3 text-sm font-medium text-[var(--warn)]" role="alert">
                {foodError}
              </p>
            )}
            <div className="mt-4 flex gap-2">
              <button
                type="submit"
                disabled={addFood.isPending}
                className="flex-1 rounded-xl bg-[var(--accent)] px-4 py-3 font-display text-base font-bold text-white disabled:opacity-50"
              >
                {addFood.isPending
                  ? "Saving…"
                  : editingFoodId != null
                    ? "Save changes"
                    : "Add food"}
              </button>
              {editingFoodId != null && (
                <button
                  type="button"
                  onClick={cancelEditFood}
                  className="rounded-xl bg-[var(--surface-alt)] px-4 py-3 text-base font-medium text-[var(--text)]"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          {/* Food entries for the day */}
          <div className="mt-4">
            {foodQuery.isPending ? (
              <p className="text-sm text-[var(--dim)]">Loading food…</p>
            ) : foodEntries.length === 0 ? (
              <p className="rounded-3xl bg-[var(--surface)] p-5 text-center text-sm text-[var(--dim)] shadow-sm">
                Nothing logged for this day yet. Add your first meal above.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border)] rounded-3xl bg-[var(--surface)] shadow-sm">
                {foodEntries.map((entry) => (
                  <li key={entry.id} className="flex items-center gap-3 px-4 py-3">
                    {entry.hasImage && (
                      <FoodThumb entryId={entry.id} name={entry.name} />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-medium text-[var(--text)]">
                        {entry.name}
                      </p>
                      <p className="text-xs text-[var(--dim)]">
                        {mealLabel(entry.meal)}
                        {entry.note ? ` · ${entry.note}` : ""}
                      </p>
                      {macroSummary(entry) && (
                        <p className="mt-0.5 text-xs text-[var(--dim)]">
                          {macroSummary(entry)}
                        </p>
                      )}
                      <button
                        type="button"
                        aria-label={`Log ${entry.name} again on this day`}
                        onClick={() => duplicateFood.mutate(entry.id)}
                        disabled={duplicateFood.isPending}
                        className="mt-1 text-xs font-semibold text-[var(--accent)] underline disabled:opacity-50"
                      >
                        Log again
                      </button>
                    </div>
                    <span className="font-display text-base font-bold text-[var(--text)]">
                      {fmt(entry.calories)}
                      <span className="ml-1 text-xs font-medium text-[var(--dim)]">
                        kcal
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Edit ${entry.name}`}
                      onClick={() => startEditFood(entry)}
                      className="rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm font-medium text-[var(--text)]"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${entry.name}`}
                      onClick={() => deleteFood.mutate(entry.id)}
                      className="rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm font-medium text-[var(--warn)]"
                    >
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Steps */}
        <section aria-label="Steps" className="mt-8">
          <h2 className="font-display text-xl font-bold text-[var(--text)]">
            Steps
          </h2>
          <form
            onSubmit={submitSteps}
            className="mt-3 rounded-3xl bg-[var(--surface)] p-4 shadow-sm"
          >
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr]">
              <div>
                <label htmlFor="steps-count" className={labelCls}>
                  Add steps
                </label>
                <input
                  id="steps-count"
                  aria-label="Step count to add"
                  className={inputCls}
                  inputMode="numeric"
                  placeholder="e.g. 3200"
                  {...FIELDS.addStepEntry.steps}
                  value={stepsInput}
                  onChange={(e) => setStepsInput(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="steps-source" className={labelCls}>
                  Source <span className="font-normal text-[var(--dim)]">(optional)</span>
                </label>
                <input
                  id="steps-source"
                  aria-label="Step source"
                  className={inputCls}
                  placeholder="e.g. morning walk, phone"
                  {...FIELDS.addStepEntry.source}
                  value={stepsSource}
                  onChange={(e) => setStepsSource(e.target.value)}
                />
              </div>
            </div>
            {stepsError && (
              <p className="mt-3 text-sm font-medium text-[var(--warn)]" role="alert">
                {stepsError}
              </p>
            )}
            <button
              type="submit"
              disabled={addSteps.isPending}
              className="mt-4 w-full rounded-xl bg-[var(--accent)] px-4 py-3 font-display text-base font-bold text-white disabled:opacity-50"
            >
              {addSteps.isPending ? "Saving…" : "Add steps"}
            </button>
            <div className="mt-3 flex gap-2" role="group" aria-label="Quick add steps">
              {[500, 1000, 2000].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={`Quick add ${n} steps`}
                  onClick={() => addSteps.mutate({ steps: n, source: "Quick add" })}
                  className="flex-1 rounded-xl bg-[var(--surface-alt)] px-3 py-2 text-sm font-semibold text-[var(--text)]"
                >
                  +{fmt(n)}
                </button>
              ))}
            </div>
          </form>

          <div className="mt-4">
            {stepsQuery.isPending ? (
              <p className="text-sm text-[var(--dim)]">Loading steps…</p>
            ) : stepEntries.length === 0 ? (
              <p className="rounded-3xl bg-[var(--surface)] p-5 text-center text-sm text-[var(--dim)] shadow-sm">
                No steps logged for this day yet.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border)] rounded-3xl bg-[var(--surface)] shadow-sm">
                {stepEntries.map((entry: StepEntry) => (
                  <li key={entry.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-base font-bold text-[var(--text)]">
                        {fmt(entry.steps)} steps
                      </p>
                      {entry.source && (
                        <p className="truncate text-xs text-[var(--dim)]">
                          {entry.source}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete step entry of ${entry.steps} steps`}
                      onClick={() => deleteSteps.mutate(entry.id)}
                      className="rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm font-medium text-[var(--warn)]"
                    >
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Week chart */}
        <section aria-label="Last 7 days" className="mt-8">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold text-[var(--text)]">
              Last 7 days
            </h2>
            <div className="flex gap-2" role="group" aria-label="Chart metric">
              {(["calories", "steps"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={chartMode === mode}
                  onClick={() => setChartMode(mode)}
                  className={
                    chartMode === mode
                      ? "rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
                      : "rounded-full bg-[var(--surface-alt)] px-4 py-2 text-sm font-medium text-[var(--text)]"
                  }
                >
                  {mode === "calories" ? "Calories" : "Steps"}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-3 rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
            {historyQuery.isPending ? (
              <p className="py-8 text-center text-sm text-[var(--dim)]">Loading…</p>
            ) : (
              <div className="h-44 w-full" aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weekData} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: "var(--dim)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(value) => [
                        `${fmt(Number(value))} ${chartMode === "calories" ? "kcal" : "steps"}`,
                        chartMode === "calories" ? "Calories" : "Steps",
                      ]}
                    />
                    <Bar dataKey={chartMode} radius={[6, 6, 0, 0]}>
                      {weekData.map((d) => (
                        <Cell
                          key={d.key}
                          fill={
                            chartMode === "calories" && d.calories > calorieGoal
                              ? "var(--warn)"
                              : "var(--accent)"
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            <p className="mt-1 text-center text-xs text-[var(--dim)]">
              {chartMode === "calories"
                ? `Daily calories against your ${fmt(calorieGoal)} kcal goal — over-goal days turn amber.`
                : `Daily steps against your ${fmt(stepGoal)} step goal.`}
            </p>
          </div>
        </section>

        {/* Heart snapshot */}
        <section aria-label="Heart snapshot" className="mt-8">
          <h2 className="font-display text-xl font-bold text-[var(--text)]">
            Heart snapshot — last 7 days
          </h2>
          <div className="mt-3 rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
            {historyQuery.isPending ? (
              <p className="py-4 text-center text-sm text-[var(--dim)]">Loading…</p>
            ) : snapshot.loggedDays === 0 && snapshot.avgSteps === 0 ? (
              <p className="py-4 text-center text-sm text-[var(--dim)]">
                Log food with macro breakdowns and keep your steps coming in,
                and this fills in with the numbers that matter for cholesterol.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-xl bg-[var(--surface-alt)] px-2 py-3 text-center">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--dim)]">
                      Avg saturated fat
                    </p>
                    <p
                      className={
                        snapshot.avgSatFat != null &&
                        snapshot.avgSatFat > SAT_FAT_GUIDE_G
                          ? "font-display text-lg font-bold text-[var(--warn)]"
                          : "font-display text-lg font-bold text-[var(--text)]"
                      }
                    >
                      {snapshot.avgSatFat != null
                        ? `${fmtG(Math.round(snapshot.avgSatFat * 10) / 10)} g`
                        : "—"}
                    </p>
                    <p className="text-[11px] text-[var(--dim)]">
                      per logged day · guide ≤ {SAT_FAT_GUIDE_G} g
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-alt)] px-2 py-3 text-center">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--dim)]">
                      Days within guide
                    </p>
                    <p className="font-display text-lg font-bold text-[var(--text)]">
                      {snapshot.daysWithinGuide} of {snapshot.loggedDays}
                    </p>
                    <p className="text-[11px] text-[var(--dim)]">
                      logged days at ≤ {SAT_FAT_GUIDE_G} g sat fat
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-alt)] px-2 py-3 text-center">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--dim)]">
                      Avg fiber
                    </p>
                    <p className="font-display text-lg font-bold text-[var(--text)]">
                      {snapshot.avgFiber != null
                        ? `${fmtG(Math.round(snapshot.avgFiber * 10) / 10)} g`
                        : "—"}
                    </p>
                    <p className="text-[11px] text-[var(--dim)]">
                      per logged day · fiber helps cholesterol
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-alt)] px-2 py-3 text-center">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--dim)]">
                      Step streak
                    </p>
                    <p className="font-display text-lg font-bold text-[var(--text)]">
                      {snapshot.streak} {snapshot.streak === 1 ? "day" : "days"}
                    </p>
                    <p className="text-[11px] text-[var(--dim)]">
                      at your {fmt(stepGoal)} goal · 7-day avg {fmt(snapshot.avgSteps)}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-sm text-[var(--dim)]">
                  {snapshot.avgSatFat != null &&
                  snapshot.avgUnsatFat != null &&
                  snapshot.avgUnsatFat > snapshot.avgSatFat
                    ? "Your unsaturated fats are running ahead of saturated — that's the favorable side of the ledger for LDL and ApoB. "
                    : ""}
                  The saturated-fat guide is the American Heart Association's
                  ~{SAT_FAT_GUIDE_G} g a day on a 2,000 kcal diet, since
                  saturated fat is the part of the plate that tends to raise
                  LDL cholesterol and ApoB.
                </p>
              </>
            )}
          </div>
        </section>

        {/* Blood work & meal plan */}
        <section aria-label="Blood work and meal plan" className="mt-8">
          <h2 className="font-display text-xl font-bold text-[var(--text)]">
            Blood work &amp; meal plan
          </h2>
          <p className="mt-1 text-sm text-[var(--dim)]">
            Upload your lab report and get a 7-day meal plan built around your
            results — cholesterol and ApoB included.
          </p>

          <div className="mt-3 rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
            <input
              ref={labFileInputRef}
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              className="hidden"
              aria-label="Lab report file"
              onChange={onLabFilePicked}
            />
            <button
              type="button"
              onClick={() => labFileInputRef.current?.click()}
              disabled={uploadLab.isPending}
              className="w-full rounded-xl border-2 border-dashed border-[var(--border)] px-4 py-3 text-base font-semibold text-[var(--accent)] disabled:opacity-50"
            >
              {uploadLab.isPending
                ? "Reading your lab report…"
                : "Upload blood work — photo, screenshot or PDF"}
            </button>
            <p className="mt-2 text-xs text-[var(--dim)]">
              Photos, screenshots and PDFs are all read automatically — a PDF
              is read across every one of its pages.
            </p>
            <div className="mt-4 border-t border-[var(--border)] pt-3">
              <label htmlFor="lab-text" className={labelCls}>
                Or paste your results
              </label>
              <textarea
                id="lab-text"
                aria-label="Paste your lab results as text"
                className={`${inputCls} min-h-20`}
                placeholder="e.g. Total cholesterol 212 mg/dL, LDL 148, HDL 46, Triglycerides 178, ApoB 118, HbA1c 5.9%, Vitamin D 22 ng/mL"
                {...FIELDS.createLabReportFromText.text}
                value={labText}
                onChange={(e) => setLabText(e.target.value)}
              />
              <button
                type="button"
                onClick={submitLabText}
                disabled={createLabFromText.isPending}
                className="mt-2 w-full rounded-xl bg-[var(--surface-alt)] px-4 py-2.5 text-sm font-semibold text-[var(--text)] disabled:opacity-50"
              >
                {createLabFromText.isPending ? "Reading results…" : "Save pasted results"}
              </button>
            </div>
            {labError && (
              <p className="mt-3 text-sm font-medium text-[var(--warn)]" role="alert">
                {labError}
              </p>
            )}
            {labNote && <p className="mt-3 text-sm text-[var(--dim)]">{labNote}</p>}
          </div>

          {/* Saved lab reports */}
          {labsQuery.isPending ? (
            <p className="mt-4 text-sm text-[var(--dim)]">Loading lab reports…</p>
          ) : labReports.length === 0 ? (
            <p className="mt-4 rounded-3xl bg-[var(--surface)] p-5 text-center text-sm text-[var(--dim)] shadow-sm">
              No lab reports yet. Upload your latest blood work above and your
              results will show up here.
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {labReports.map((report) => (
                <li key={report.id} className="rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-base font-bold text-[var(--text)]">
                        {report.title}
                      </p>
                      <p className="text-xs text-[var(--dim)]">
                        {report.reportDate ? `Report date ${report.reportDate} · ` : ""}
                        Added{" "}
                        {new Date(report.created_at).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                        {report.id === activeLabId ? " · Used for meal plan below" : ""}
                      </p>
                    </div>
                    {report.hasFile && (
                      <button
                        type="button"
                        aria-label={`${showLabFileId === report.id ? "Hide" : "View"} file for ${report.title}`}
                        onClick={() => setShowLabFileId(showLabFileId === report.id ? null : report.id)}
                        className="shrink-0 rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm font-medium text-[var(--text)]"
                      >
                        {showLabFileId === report.id ? "Hide file" : "View file"}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Delete lab report ${report.title}`}
                      onClick={() => deleteLab.mutate(report.id)}
                      className="shrink-0 rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm font-medium text-[var(--warn)]"
                    >
                      Delete
                    </button>
                  </div>
                  {showLabFileId === report.id && report.hasFile && (
                    <LabFileView reportId={report.id} mimeType={report.mimeType} title={report.title} />
                  )}
                  {report.summary && (
                    <p className="mt-2 text-sm text-[var(--text)]">{report.summary}</p>
                  )}
                  {report.mimeType === "application/pdf" && report.markers.length === 0 && (
                    <button
                      type="button"
                      aria-label={`Read results from this PDF: ${report.title}`}
                      disabled={rereadPdf.isPending}
                      onClick={() => {
                        setLabError(null);
                        setLabNote(null);
                        setRereadingId(report.id);
                        rereadPdf.mutate(report);
                      }}
                      className="mt-3 w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 font-display text-sm font-bold text-white disabled:opacity-50"
                    >
                      {rereadingId === report.id ? "Reading every page of your PDF…" : "Read results from this PDF"}
                    </button>
                  )}
                  {(report.goodResults.length > 0 || report.needsAttention.length > 0 || report.concerns.length > 0) && (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {report.goodResults.length > 0 && (
                        <div className="rounded-xl bg-[var(--surface-alt)] p-3">
                          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">
                            The good
                          </p>
                          <ul className="mt-1 list-disc pl-5 text-sm text-[var(--text)]">
                            {report.goodResults.map((g) => (
                              <li key={g}>{g}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {(report.needsAttention.length > 0 || report.concerns.length > 0) && (
                        <div className="rounded-xl bg-[var(--surface-alt)] p-3">
                          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--warn)]">
                            Needs attention
                          </p>
                          <ul className="mt-1 list-disc pl-5 text-sm text-[var(--text)]">
                            {(report.needsAttention.length > 0 ? report.needsAttention : report.concerns).map((c) => (
                              <li key={c}>{c}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                  {report.markers.length > 0 && (
                    <div className="mt-3 overflow-hidden rounded-xl border border-[var(--border)]">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="bg-[var(--surface-alt)] text-xs uppercase tracking-wide text-[var(--dim)]">
                            <th scope="col" className="px-3 py-2 font-semibold">Test</th>
                            <th scope="col" className="px-3 py-2 font-semibold">Result</th>
                            <th scope="col" className="px-3 py-2 font-semibold">Reference</th>
                            <th scope="col" className="px-3 py-2 font-semibold">Flag</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)]">
                          {report.markers.map((m, i) => (
                            <tr key={`${m.name}-${i}`}>
                              <td className="px-3 py-2 font-medium text-[var(--text)]">{m.name}</td>
                              <td className="px-3 py-2 text-[var(--text)]">
                                {m.value}
                                {m.unit ? ` ${m.unit}` : ""}
                              </td>
                              <td className="px-3 py-2 text-[var(--dim)]">{m.referenceRange ?? "—"}</td>
                              <td className="px-3 py-2">{flagBadge(m.flag)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {report.markers.some((m) => m.note) && (
                    <ul className="mt-2 list-disc pl-5 text-xs text-[var(--dim)]">
                      {report.markers
                        .filter((m) => m.note)
                        .map((m, i) => (
                          <li key={`${m.name}-note-${i}`}>
                            {m.name}: {m.note}
                          </li>
                        ))}
                    </ul>
                  )}
                  {report.keyFindings.length > 0 && (
                    <div className="mt-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                        Key findings
                      </p>
                      <ul className="mt-1 list-disc pl-5 text-sm text-[var(--text)]">
                        {report.keyFindings.map((f) => (
                          <li key={f}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {report.id !== activeLabId && (
                    <button
                      type="button"
                      aria-label={`Use ${report.title} for a meal plan`}
                      onClick={() => {
                        setSelectedLabId(report.id);
                        setPlanError(null);
                      }}
                      className="mt-3 text-sm font-semibold text-[var(--accent)] underline"
                    >
                      Use this report for a meal plan
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {/* Meal plan builder — veg / non-veg asked before generating */}
          {labReports.length > 0 && activeLab && (
            <div className="mt-4 rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
              <h3 className="font-display text-lg font-bold text-[var(--text)]">
                Create a meal plan from {activeLab.title}
              </h3>
              <p className="mt-1 text-sm font-medium text-[var(--text)]">
                First — veg or non-veg?
              </p>
              <p className="text-sm text-[var(--dim)]">
                The whole 7-day plan is built around your answer, so pick before
                generating.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-label="Diet preference">
                <button
                  type="button"
                  aria-pressed={dietPref === "veg"}
                  aria-label="Vegetarian meal plan"
                  onClick={() => {
                    setDietPref("veg");
                    setPlanError(null);
                  }}
                  className={
                    dietPref === "veg"
                      ? "rounded-2xl border-2 border-[var(--accent)] bg-[var(--surface-alt)] px-3 py-3 text-left"
                      : "rounded-2xl border-2 border-[var(--border)] px-3 py-3 text-left"
                  }
                >
                  <span className="font-display text-base font-bold text-[var(--text)]">Veg</span>
                  <span className="mt-0.5 block text-xs text-[var(--dim)]">
                    No meat or fish — lentils, beans, tofu, paneer, eggs &amp; dairy
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={dietPref === "nonveg"}
                  aria-label="Non-vegetarian meal plan"
                  onClick={() => {
                    setDietPref("nonveg");
                    setPlanError(null);
                  }}
                  className={
                    dietPref === "nonveg"
                      ? "rounded-2xl border-2 border-[var(--accent)] bg-[var(--surface-alt)] px-3 py-3 text-left"
                      : "rounded-2xl border-2 border-[var(--border)] px-3 py-3 text-left"
                  }
                >
                  <span className="font-display text-base font-bold text-[var(--text)]">Non-veg</span>
                  <span className="mt-0.5 block text-xs text-[var(--dim)]">
                    Fish, chicken &amp; eggs, favoring lean and fatty-fish options
                  </span>
                </button>
              </div>
              <div className="mt-3">
                <label htmlFor="plan-notes" className={labelCls}>
                  Anything else?{" "}
                  <span className="font-normal text-[var(--dim)]">(optional)</span>
                </label>
                <input
                  id="plan-notes"
                  aria-label="Notes for the meal plan"
                  className={inputCls}
                  placeholder="e.g. no spicy food, quick weekday dinners, South Indian breakfasts"
                  {...FIELDS.generateMealPlan.notes}
                  value={planNotes}
                  onChange={(e) => setPlanNotes(e.target.value)}
                />
              </div>
              {planError && (
                <p className="mt-3 text-sm font-medium text-[var(--warn)]" role="alert">
                  {planError}
                </p>
              )}
              <button
                type="button"
                onClick={submitGeneratePlan}
                disabled={generatePlan.isPending}
                className="mt-4 w-full rounded-xl bg-[var(--accent)] px-4 py-3 font-display text-base font-bold text-white disabled:opacity-50"
              >
                {generatePlan.isPending
                  ? "Building your 7-day plan…"
                  : dietPref == null
                    ? "Choose veg or non-veg to generate"
                    : `Generate 7-day ${dietPref === "veg" ? "veg" : "non-veg"} meal plan`}
              </button>
              {generatePlan.isPending && (
                <p className="mt-2 text-center text-xs text-[var(--dim)]">
                  This reads your labs and plans a full week — it can take a minute.
                </p>
              )}
              {logPlanNote && (
                <p className="mt-2 text-center text-sm font-medium text-[var(--accent)]">
                  {logPlanNote}
                </p>
              )}
            </div>
          )}

          {/* Saved meal plans */}
          {plansQuery.isPending ? (
            <p className="mt-4 text-sm text-[var(--dim)]">Loading meal plans…</p>
          ) : mealPlans.length > 0 ? (
            <ul className="mt-4 space-y-3">
              {mealPlans.map((plan) => (
                <li key={plan.id} className="rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-base font-bold text-[var(--text)]">
                        {plan.title}
                      </p>
                      <p className="text-xs text-[var(--dim)]">
                        {plan.dietPreference === "veg" ? "Vegetarian" : "Non-vegetarian"} ·{" "}
                        {new Date(plan.created_at).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                        {" · "}Tap a day to see meals, and log any meal straight into{" "}
                        {prettyDate(date, todayKey)}.
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-expanded={openPlanId === plan.id}
                      aria-label={`${openPlanId === plan.id ? "Hide" : "Show"} meal plan ${plan.title}`}
                      onClick={() => setOpenPlanId(openPlanId === plan.id ? null : plan.id)}
                      className="shrink-0 rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm font-medium text-[var(--text)]"
                    >
                      {openPlanId === plan.id ? "Hide plan" : "View plan"}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete meal plan ${plan.title}`}
                      onClick={() => deletePlan.mutate(plan.id)}
                      className="shrink-0 rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm font-medium text-[var(--warn)]"
                    >
                      Delete
                    </button>
                  </div>
                  {openPlanId === plan.id && (
                    <MealPlanView
                      plan={plan}
                      loggingKey={loggingKey}
                      onLogMeal={(name, calories, meal, key) => {
                        setLoggingKey(key);
                        setLogPlanNote(null);
                        logPlanMeal.mutate({ name, calories, meal });
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-3 px-1 text-xs text-[var(--dim)]">
            Meal plans are general nutrition information based on the results
            read from your report — not medical advice. Discuss out-of-range
            results with your clinician.
          </p>
        </section>

        {/* History */}
        <section aria-label="Recent days" className="mt-8">
          <h2 className="font-display text-xl font-bold text-[var(--text)]">
            Recent days
          </h2>
          <div className="mt-3">
            {historyQuery.isPending ? (
              <p className="text-sm text-[var(--dim)]">Loading history…</p>
            ) : historyDays.length === 0 ? (
              <p className="rounded-3xl bg-[var(--surface)] p-5 text-center text-sm text-[var(--dim)] shadow-sm">
                Past days you log will show up here.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border)] rounded-3xl bg-[var(--surface)] shadow-sm">
                {historyDays.slice(0, 14).map((d) => (
                  <li key={d.date}>
                    <button
                      type="button"
                      aria-label={`View ${fullDate(d.date)}`}
                      onClick={() => setDate(d.date)}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-base font-medium text-[var(--text)]">
                          {prettyDate(d.date, todayKey)}
                        </p>
                        <p className="text-xs text-[var(--dim)]">
                          {d.foodCount} food {d.foodCount === 1 ? "entry" : "entries"}
                          {d.proteinG > 0 || d.carbsG > 0
                            ? ` · P ${fmtG(d.proteinG)}g · C ${fmtG(d.carbsG)}g`
                            : ""}
                          {d.saturatedFatG > 0 || d.unsaturatedFatG > 0
                            ? ` · Sat ${fmtG(d.saturatedFatG)}g · Unsat ${fmtG(d.unsaturatedFatG)}g`
                            : ""}
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-[var(--text)]">
                        {fmt(d.calories)} kcal
                      </span>
                      <span className="text-sm text-[var(--dim)]">
                        {fmt(d.steps)} steps
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Goals */}
        <section aria-label="Daily goals" className="mt-8">
          <h2 className="font-display text-xl font-bold text-[var(--text)]">
            Daily goals
          </h2>
          <form
            className="mt-3 rounded-3xl bg-[var(--surface)] p-4 shadow-sm"
            onSubmit={(e) => {
              e.preventDefault();
              const cal = Number(goalCalValue);
              const st = Number(goalStepsValue);
              if (
                Number.isNaN(cal) || cal < 100 || cal > 20000 ||
                Number.isNaN(st) || st < 100 || st > 200000
              ) {
                setGoalError(
                  "Enter a calorie goal between 100 and 20,000 and a step goal between 100 and 200,000.",
                );
                return;
              }
              setGoalError(null);
              saveGoals.mutate({ calorieGoal: cal, stepGoal: st });
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="goal-calories" className={labelCls}>
                  Calorie goal (kcal)
                </label>
                <input
                  id="goal-calories"
                  aria-label="Daily calorie goal"
                  className={inputCls}
                  inputMode="numeric"
                  {...FIELDS.updateGoals.calorieGoal}
                  value={goalCalValue}
                  onChange={(e) =>
                    setGoalDraft({
                      cal: e.target.value,
                      steps: goalStepsValue,
                    })
                  }
                />
              </div>
              <div>
                <label htmlFor="goal-steps" className={labelCls}>
                  Step goal
                </label>
                <input
                  id="goal-steps"
                  aria-label="Daily step goal"
                  className={inputCls}
                  inputMode="numeric"
                  {...FIELDS.updateGoals.stepGoal}
                  value={goalStepsValue}
                  onChange={(e) =>
                    setGoalDraft({ cal: goalCalValue, steps: e.target.value })
                  }
                />
              </div>
            </div>
            {goalError && (
              <p className="mt-3 text-sm font-medium text-[var(--warn)]" role="alert">
                {goalError}
              </p>
            )}
            <button
              type="submit"
              disabled={saveGoals.isPending || goalDraft == null}
              className="mt-4 w-full rounded-xl bg-[var(--accent)] px-4 py-3 font-display text-base font-bold text-white disabled:opacity-50"
            >
              {saveGoals.isPending ? "Saving…" : "Save goals"}
            </button>
            {goalSaved && (
              <p className="mt-2 text-center text-sm font-medium text-[var(--accent)]">
                Goals saved.
              </p>
            )}
          </form>
        </section>
      </main>
    </div>
  );
}
