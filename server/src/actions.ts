import {
defineAction,
z,
type ActionsModule,
type Ctx,
} from "@hatch/space-sdk";
import { asc, desc, eq, gte } from "drizzle-orm";
import * as schema from "./schema";

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD");

const mealEnum = z.enum(["breakfast", "lunch", "dinner", "snack"]);

const grams = z.number().min(0).max(5000);

const macroFields = {
  proteinG: grams.nullable().optional(),
  carbsG: grams.nullable().optional(),
  sugarG: grams.nullable().optional(),
  fiberG: grams.nullable().optional(),
  saturatedFatG: grams.nullable().optional(),
  unsaturatedFatG: grams.nullable().optional(),
  sodiumMg: z.number().min(0).max(100000).nullable().optional(),
};

const foodEntryShape = z.object({
  id: z.number(),
  date: z.string(),
  name: z.string(),
  calories: z.number(),
  meal: mealEnum,
  note: z.string().nullable(),
  proteinG: z.number().nullable(),
  carbsG: z.number().nullable(),
  sugarG: z.number().nullable(),
  fiberG: z.number().nullable(),
  saturatedFatG: z.number().nullable(),
  unsaturatedFatG: z.number().nullable(),
  sodiumMg: z.number().nullable(),
  hasImage: z.boolean(),
  created_at: z.string(),
});

const stepEntryShape = z.object({
  id: z.number(),
  date: z.string(),
  steps: z.number(),
  source: z.string().nullable(),
  created_at: z.string(),
});

const goalsShape = z.object({
  calorieGoal: z.number(),
  stepGoal: z.number(),
});

type FoodRow = typeof schema.foodEntries.$inferSelect;

function foodRowToShape(row: FoodRow): z.infer<typeof foodEntryShape> {
  return {
    id: row.id,
    date: row.date,
    name: row.name,
    calories: row.calories,
    meal: row.meal,
    note: row.note,
    proteinG: row.proteinG,
    carbsG: row.carbsG,
    sugarG: row.sugarG,
    fiberG: row.fiberG,
    saturatedFatG: row.saturatedFatG,
    unsaturatedFatG: row.unsaturatedFatG,
    sodiumMg: row.sodiumMg,
    hasImage: row.imageBlobKey != null,
    created_at: row.createdAt.toISOString(),
  };
}

async function loadGoals(
  ctx: Ctx,
): Promise<{ calorieGoal: number; stepGoal: number }> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.settings).limit(1);
  const row = rows[0];
  if (row) return { calorieGoal: row.calorieGoal, stepGoal: row.stepGoal };
  return { calorieGoal: 2000, stepGoal: 10000 };
}

const estimateShape = z.object({
  name: z.string(),
  calories: z.number(),
  proteinG: z.number().nullable(),
  carbsG: z.number().nullable(),
  sugarG: z.number().nullable(),
  fiberG: z.number().nullable(),
  saturatedFatG: z.number().nullable(),
  unsaturatedFatG: z.number().nullable(),
  sodiumMg: z.number().nullable(),
  heartNote: z.string(),
  details: z.string(),
  assumptions: z.array(z.string()),
});

const ESTIMATE_RULES = [
  "Work through the meal item by item:",
  "1. Identify every distinct food and drink, including the easy-to-miss items that carry much of the fat and sodium: sauces, dressings, gravies, cooking oils, butter or ghee, cheese, and garnishes.",
  "2. Judge each item's portion and estimate its weight or volume, then estimate that item's calories, protein, total carbohydrates, sugar, fiber, saturated fat, unsaturated fat (monounsaturated plus polyunsaturated), and sodium from standard USDA-style nutrition values. Add the items up for the totals.",
  "3. Cross-check before answering: the calorie total should roughly match the macros — about 4 kcal per gram of protein, 4 kcal per gram of carbohydrate, and 9 kcal per gram of total fat, where total fat is saturated plus unsaturated. Saturated plus unsaturated fat should account for essentially all of the meal's fat. If the numbers do not line up, fix them.",
  "Also return details: a short item-by-item breakdown naming each food, its estimated portion, and its approximate calories, so the person can spot anything you misread. And assumptions: anything you had to guess that could swing the numbers — portion size, oil or butter used in cooking, dressing amount, regular vs low-fat version. Keep each assumption short; an empty list is fine when the meal is unambiguous.",
  "Name the meal concisely, the way a person would log it. Also give a short heartNote: one plain sentence on how this food's fat profile fits cholesterol-conscious eating — saturated fat tends to raise LDL cholesterol and ApoB, while unsaturated fats and fiber are the favorable side. Keep it factual and brief, not medical advice.",
].join("\n");

export const Actions = {
  getGoals: defineAction({
    description: "Returns the user's daily calorie and step goals.",
    request: z.object({}),
    response: goalsShape,
    async handler(ctx) {
      return loadGoals(ctx);
    },
  }),

  updateGoals: defineAction({
    description: "Saves the user's daily calorie and step goals.",
    request: z.object({
      calorieGoal: z.number().int().min(100).max(20000),
      stepGoal: z.number().int().min(100).max(200000),
    }),
    response: goalsShape,
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.settings).limit(1);
      if (existing[0]) {
        await db
          .update(schema.settings)
          .set({ calorieGoal: args.calorieGoal, stepGoal: args.stepGoal })
          .where(eq(schema.settings.id, existing[0].id));
      } else {
        await db.insert(schema.settings).values({
          id: 1,
          calorieGoal: args.calorieGoal,
          stepGoal: args.stepGoal,
        });
      }
      ctx.invalidateQueries();
      return { calorieGoal: args.calorieGoal, stepGoal: args.stepGoal };
    },
  }),

  listFoodEntries: defineAction({
    description: "Lists food entries logged for one day, oldest first.",
    request: z.object({ date: dateString }),
    response: z.object({ entries: z.array(foodEntryShape) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.foodEntries)
        .where(eq(schema.foodEntries.date, args.date))
        .orderBy(asc(schema.foodEntries.id));
      return { entries: rows.map(foodRowToShape) };
    },
  }),

  addFoodEntry: defineAction({
    description:
      "Adds a food entry with name, calories, meal, and an optional macro breakdown for a day.",
    request: z.object({
      date: dateString,
      name: z.string().min(1).max(200),
      calories: z.number().int().min(0).max(10000),
      meal: mealEnum,
      note: z.string().max(500).optional(),
      imageBlobKey: z.string().max(500).optional(),
      ...macroFields,
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const result = await db
        .insert(schema.foodEntries)
        .values({
          date: args.date,
          name: args.name,
          calories: args.calories,
          meal: args.meal,
          note: args.note ?? null,
          proteinG: args.proteinG ?? null,
          carbsG: args.carbsG ?? null,
          sugarG: args.sugarG ?? null,
          fiberG: args.fiberG ?? null,
          saturatedFatG: args.saturatedFatG ?? null,
          unsaturatedFatG: args.unsaturatedFatG ?? null,
          sodiumMg: args.sodiumMg ?? null,
          imageBlobKey: args.imageBlobKey ?? null,
        })
        .returning({ id: schema.foodEntries.id });
      const inserted = result[0];
      if (!inserted) throw new Error("addFoodEntry: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateFoodEntry: defineAction({
    description:
      "Edits an existing food entry's name, calories, meal, note, or macro breakdown.",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().min(1).max(200),
      calories: z.number().int().min(0).max(10000),
      meal: mealEnum,
      note: z.string().max(500).nullable().optional(),
      ...macroFields,
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.foodEntries)
        .set({
          name: args.name,
          calories: args.calories,
          meal: args.meal,
          note: args.note ?? null,
          proteinG: args.proteinG ?? null,
          carbsG: args.carbsG ?? null,
          sugarG: args.sugarG ?? null,
          fiberG: args.fiberG ?? null,
          saturatedFatG: args.saturatedFatG ?? null,
          unsaturatedFatG: args.unsaturatedFatG ?? null,
          sodiumMg: args.sodiumMg ?? null,
        })
        .where(eq(schema.foodEntries.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteFoodEntry: defineAction({
    description: "Deletes one food entry by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.foodEntries)
        .where(eq(schema.foodEntries.id, args.id))
        .limit(1);
      const row = rows[0];
      if (row?.imageBlobKey) {
        await ctx.blobs.delete(row.imageBlobKey).catch(() => undefined);
      }
      await db
        .delete(schema.foodEntries)
        .where(eq(schema.foodEntries.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getFoodImageUrl: defineAction({
    description: "Returns a viewable URL for a food entry's attached photo.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ url: z.string().nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.foodEntries)
        .where(eq(schema.foodEntries.id, args.id))
        .limit(1);
      const key = rows[0]?.imageBlobKey;
      if (!key) return { url: null };
      const url = await ctx.blobs.getUrl(key);
      return { url };
    },
  }),

  estimateFoodFromPhoto: defineAction({
    description:
      "Estimates calories and a macro breakdown from a food photo and stores the photo, returning the estimate plus the stored photo key.",
    request: z.object({
      dataBase64: z.string().min(1),
      mimeType: z.string(),
      hint: z.string().max(300).optional(),
    }),
    response: z.object({
      estimate: estimateShape.nullable(),
      imageBlobKey: z.string(),
      error: z.string().nullable(),
    }),
    async handler(ctx, args) {
      if (args.mimeType !== "image/jpeg" && args.mimeType !== "image/png") {
        return {
          estimate: null,
          imageBlobKey: "",
          error: "That image type isn't supported — please use a JPEG or PNG photo or screenshot.",
        };
      }
      const bytes = Buffer.from(args.dataBase64, "base64");
      const key = `food-photos/${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      const hint = args.hint?.trim();
      const result = await ctx.inference.complete(
        [
          "Look at this photo or screenshot of a meal and estimate its nutrition for the portion shown, for a food log. The person uses these numbers to track protein, carbohydrates, and fats for cholesterol-conscious eating, so accuracy matters. Judge portions from visual cues: plate and utensil size, standard serving sizes, and any packaging or menu text visible.",
          ESTIMATE_RULES,
          hint
            ? `The person adds this about the meal — trust it over what the photo seems to show: ${hint}`
            : "",
        ]
          .filter(Boolean)
          .join("\n"),
        {
          schema: estimateShape,
          images: [
            {
              dataBase64: args.dataBase64,
              mimeType: args.mimeType,
              caption: "Food to estimate calories and macros for",
            },
          ],
        },
      );
      return { estimate: result, imageBlobKey: key, error: null };
    },
  }),

  estimateFoodFromText: defineAction({
    description:
      "Estimates calories and a macro breakdown from a written description of a meal.",
    request: z.object({
      description: z.string().trim().min(3).max(500),
    }),
    response: z.object({
      estimate: estimateShape.nullable(),
      error: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const result = await ctx.inference.complete(
        [
          `Estimate the nutrition of this meal, described by the person logging it: "${args.description}"`,
          "Parse the items and any quantities or portion words in the description. Where a portion is not stated, assume a typical single serving and say so in the assumptions.",
          ESTIMATE_RULES,
        ].join("\n"),
        { schema: estimateShape },
      );
      return { estimate: result, error: null };
    },
  }),

  duplicateFoodEntry: defineAction({
    description:
      "Copies an existing food entry onto a day, for quickly re-logging a food eaten before.",
    request: z.object({
      id: z.number().int().positive(),
      date: dateString,
      meal: mealEnum.optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.foodEntries)
        .where(eq(schema.foodEntries.id, args.id))
        .limit(1);
      const row = rows[0];
      if (!row) throw new Error("That entry no longer exists.");
      const result = await db
        .insert(schema.foodEntries)
        .values({
          date: args.date,
          name: row.name,
          calories: row.calories,
          meal: args.meal ?? row.meal,
          note: row.note,
          proteinG: row.proteinG,
          carbsG: row.carbsG,
          sugarG: row.sugarG,
          fiberG: row.fiberG,
          saturatedFatG: row.saturatedFatG,
          unsaturatedFatG: row.unsaturatedFatG,
          sodiumMg: row.sodiumMg,
          // The photo stays with the original entry; deleting that entry
          // deletes its blob, so the copy does not reference it.
          imageBlobKey: null,
        })
        .returning({ id: schema.foodEntries.id });
      const inserted = result[0];
      if (!inserted) throw new Error("duplicateFoodEntry: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  listStepEntries: defineAction({
    description: "Lists step entries logged for one day, oldest first.",
    request: z.object({ date: dateString }),
    response: z.object({ entries: z.array(stepEntryShape) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.stepEntries)
        .where(eq(schema.stepEntries.date, args.date))
        .orderBy(asc(schema.stepEntries.id));
      return {
        entries: rows.map((row) => ({
          id: row.id,
          date: row.date,
          steps: row.steps,
          source: row.source,
          created_at: row.createdAt.toISOString(),
        })),
      };
    },
  }),

  addStepEntry: defineAction({
    description: "Adds a step count entry for a day, with an optional source note.",
    request: z.object({
      date: dateString,
      steps: z.number().int().min(1).max(200000),
      source: z.string().max(200).optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const result = await db
        .insert(schema.stepEntries)
        .values({
          date: args.date,
          steps: args.steps,
          source: args.source ?? null,
        })
        .returning({ id: schema.stepEntries.id });
      const inserted = result[0];
      if (!inserted) throw new Error("addStepEntry: insert returned no rows");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  deleteStepEntry: defineAction({
    description: "Deletes one step entry by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.stepEntries)
        .where(eq(schema.stepEntries.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getHistory: defineAction({
    description:
      "Returns per-day calorie, step, and macro totals for every day on or after the given date, newest day first.",
    request: z.object({ since: dateString }),
    response: z.object({
      days: z.array(
        z.object({
          date: z.string(),
          calories: z.number(),
          steps: z.number(),
          foodCount: z.number(),
          proteinG: z.number(),
          carbsG: z.number(),
          fiberG: z.number(),
          sugarG: z.number(),
          saturatedFatG: z.number(),
          unsaturatedFatG: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const food = await db
        .select()
        .from(schema.foodEntries)
        .where(gte(schema.foodEntries.date, args.since))
        .orderBy(desc(schema.foodEntries.date));
      const steps = await db
        .select()
        .from(schema.stepEntries)
        .where(gte(schema.stepEntries.date, args.since))
        .orderBy(desc(schema.stepEntries.date));
      type DayTotals = {
        calories: number;
        steps: number;
        foodCount: number;
        proteinG: number;
        carbsG: number;
        fiberG: number;
        sugarG: number;
        saturatedFatG: number;
        unsaturatedFatG: number;
      };
      const empty = (): DayTotals => ({
        calories: 0,
        steps: 0,
        foodCount: 0,
        proteinG: 0,
        carbsG: 0,
        fiberG: 0,
        sugarG: 0,
        saturatedFatG: 0,
        unsaturatedFatG: 0,
      });
      const byDate = new Map<string, DayTotals>();
      for (const row of food) {
        const cur = byDate.get(row.date) ?? empty();
        cur.calories += row.calories;
        cur.foodCount += 1;
        cur.proteinG += row.proteinG ?? 0;
        cur.carbsG += row.carbsG ?? 0;
        cur.fiberG += row.fiberG ?? 0;
        cur.sugarG += row.sugarG ?? 0;
        cur.saturatedFatG += row.saturatedFatG ?? 0;
        cur.unsaturatedFatG += row.unsaturatedFatG ?? 0;
        byDate.set(row.date, cur);
      }
      for (const row of steps) {
        const cur = byDate.get(row.date) ?? empty();
        cur.steps += row.steps;
        byDate.set(row.date, cur);
      }
      const days = [...byDate.entries()]
        .map(([date, v]) => ({ date, ...v }))
        .sort((a, b) => (a.date < b.date ? 1 : -1));
      return { days };
    },
  }),
} satisfies ActionsModule;
