// The rehearsal behind the look ahead: it draws the chapter ahead of play on a canvas that paints
// nothing, a little each frame, and then plans the names from the spots open to each.

import { drawFrame, newFrameState, PlanLayer, seatCaption } from './draw';
import type { DrawInput, FrameState, LabelLayer } from './draw';
import { noPaint } from './draw-kit';
import { PLAN_STEP_MS, planBits } from './lookahead';
import type { Plan, PlanItem } from './lookahead';
import type { Project } from './project';
import type { Rig } from './types';

/** STEP_BUDGET_MS is how long one frame may spend rehearsing. */
const STEP_BUDGET_MS = 5;

/** blankCanvas returns a drawing context that measures text and paints nothing. */
export function blankCanvas(): CanvasRenderingContext2D {
  const real = document.createElement('canvas').getContext('2d')!, none = () => {}, wide = new Map<string, TextMetrics>();
  const paint = { addColorStop: none };
  const own: Record<string, unknown> = {
    canvas: real.canvas, font: '', letterSpacing: '0px',
    createLinearGradient: () => paint, createRadialGradient: () => paint, createPattern: () => null, getTransform: () => new DOMMatrix(),
    createImageData: real.createImageData.bind(real), getImageData: real.getImageData.bind(real),
  };
  // save and restore keep the font, which is all a measure depends on.
  const kept: [unknown, unknown][] = [];
  own.save = () => { kept.push([own.font, own.letterSpacing]); };
  own.restore = () => { const k = kept.pop(); if (k) [own.font, own.letterSpacing] = k; };
  own.measureText = (text: string) => {
    const key = `${own.font}|${own.letterSpacing}|${text}`;
    let m = wide.get(key);
    if (!m) {
      real.font = own.font as string;
      real.letterSpacing = own.letterSpacing as string;
      wide.set(key, (m = real.measureText(text)));
    }
    return m;
  };
  for (const k in real) if (!(k in own) && typeof (real as unknown as Record<string, unknown>)[k] === 'function') own[k] = none;
  const blank = own as unknown as CanvasRenderingContext2D;
  noPaint.add(blank);
  return blank;
}

/** Rehearsal plans one chapter's names for one view, a few steps each frame. */
export class Rehearsal {
  private view = '';
  private boxes = '';
  private steps: Map<string, PlanItem>[] = [];
  private fs: FrameState | null = null;
  private g: CanvasRenderingContext2D | null = null;
  private plan: Plan | null = null;
  private work: Generator<undefined, Plan> | null = null;
  private ready = false;
  /** cost holds the time spent rehearsing and planning, in ms, for the trial's measure. */
  cost = { runs: 0, draw: 0, plan: 0, worst: 0, doneAt: 0 };

  /** step rehearses for up to budget ms. view names the chapter and the camera, and boxes the panels
   * over the stage. A change of panels keeps the plan in use until the new one is ready. */
  step(view: string, boxes: string, input: Omit<DrawInput, 'g' | 'project' | 't' | 'bearing' | 'veiled'>, ahead: (v: Rig) => Project, budget = STEP_BUDGET_MS): void {
    if (view !== this.view || boxes !== this.boxes) {
      if (view !== this.view) this.plan = null;
      this.view = view;
      this.boxes = boxes;
      this.steps = [];
      this.work = null;
      this.ready = false;
      this.fs = { ...newFrameState(), labels: new PlanLayer() };
      this.cost.runs++;
    }
    const end = input.chapter.endMs;
    if (this.ready || !input.views || !this.fs) return;
    const a = performance.now(), layer = this.fs.labels as PlanLayer;
    this.g ??= blankCanvas();
    while (performance.now() - a < budget && this.steps.length * PLAN_STEP_MS <= end) {
      const t = this.steps.length * PLAN_STEP_MS, v = input.views.at(t);
      const frame: DrawInput = { ...input, g: this.g, project: ahead(v), t };
      seatCaption(frame, this.fs);
      drawFrame(frame, this.fs);
      this.steps.push(layer.open);
    }
    const b = performance.now();
    this.cost.draw += b - a;
    if (this.steps.length * PLAN_STEP_MS > end) {
      this.work ??= planBits(this.steps);
      while (performance.now() - a < budget) {
        const bit = this.work.next();
        if (!bit.done) continue;
        this.plan = bit.value;
        this.ready = true;
        this.steps = [];
        this.work = null;
        this.cost.doneAt = performance.now();
        break;
      }
      this.cost.plan += performance.now() - b;
    }
    this.cost.worst = Math.max(this.cost.worst, performance.now() - a);
  }

  /** lead sets the labels to follow the plan at scene time t, or to lay out as they come. */
  lead(labels: LabelLayer, t: number): void {
    const plan = this.plan, n = Math.floor(t / PLAN_STEP_MS);
    labels.guide = plan && ((key) => {
      const p = plan.get(key), now = p?.get(n), next = p?.get(n + 1);
      if (now === undefined && next === undefined) return undefined;
      return [now, next, p!.get(n - 1)].filter((x): x is number => x !== undefined);
    });
  }
}
