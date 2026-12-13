// Walkthrough system — step-by-step guides with replay.
// Like NUS walkthrough: shows steps as a checklist that ticks off.
// Walkthroughs can be replayed without calling the AI model again —
// the step sequence is stored locally.

/**
 * A walkthrough is a sequence of steps. Each step has:
 *  - id: unique identifier
 *  - title: short description shown in the checklist
 *  - detail: longer explanation (optional)
 *  - target: optional selector/coordinates for "click here" highlighting
 *  - action: optional hands action to execute when step is activated
 *  - done: boolean — has the user completed this step?
 *
 * Walkthroughs are created from AI plans (Hands mode) or manually.
 * Once created, they persist and can be replayed without the model.
 */

export class Walkthrough {
  constructor(opts = {}) {
    this.id = opts.id || generateId()
    this.title = opts.title || 'Walkthrough'
    this.steps = opts.steps || []
    this.currentStep = 0
    this.createdAt = opts.createdAt || Date.now()
    this.source = opts.source || 'ai' // 'ai' or 'manual'
    this.completed = false
  }

  toJSON() {
    return {
      id: this.id,
      title: this.title,
      steps: this.steps,
      currentStep: this.currentStep,
      createdAt: this.createdAt,
      source: this.source,
      completed: this.completed,
    }
  }

  static fromJSON(data) {
    const wt = new Walkthrough(data)
    return wt
  }

  addStep(step) {
    this.steps.push({
      id: step.id || generateId(),
      title: step.title || 'Step',
      detail: step.detail || '',
      target: step.target || null,
      action: step.action || null,
      done: false,
    })
    return this.steps.length - 1
  }

  /**
   * Advance to the next step. Marks current as done.
   * Returns the next step or null if walkthrough is complete.
   */
  next() {
    if (this.currentStep < this.steps.length) {
      this.steps[this.currentStep].done = true
      this.currentStep++
    }
    if (this.currentStep >= this.steps.length) {
      this.completed = true
      return null
    }
    return this.steps[this.currentStep]
  }

  /**
   * Go back to the previous step. Unmarks current.
   */
  prev() {
    if (this.currentStep > 0) {
      this.currentStep--
      this.steps[this.currentStep].done = false
    }
    return this.currentStep < this.steps.length ? this.steps[this.currentStep] : null
  }

  /**
   * Jump to a specific step by index.
   */
  goTo(index) {
    if (index < 0 || index >= this.steps.length) return null
    // Mark all steps before index as done
    for (let i = 0; i < index; i++) this.steps[i].done = true
    // Unmark from index onwards
    for (let i = index; i < this.steps.length; i++) this.steps[i].done = false
    this.currentStep = index
    this.completed = false
    return this.steps[index]
  }

  current() {
    if (this.currentStep >= this.steps.length) return null
    return this.steps[this.currentStep]
  }

  /**
   * Build a checklist representation for the UI.
   */
  checklist() {
    return this.steps.map((s, i) => ({
      index: i,
      title: s.title,
      done: s.done,
      current: i === this.currentStep,
    }))
  }

  /**
   * Replay from the beginning — reset all steps.
   * This is the "replay without model" feature: the step sequence
   * is already stored, so we just reset and walk through again.
   */
  replay() {
    for (const s of this.steps) s.done = false
    this.currentStep = 0
    this.completed = false
    return this.current()
  }
}

function generateId() {
  return 'wt-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

/**
 * Convert an AI plan (from Hands mode) into a walkthrough.
 * Each plan step becomes a walkthrough step.
 */
export function planToWalkthrough(plan, title = 'Task walkthrough') {
  const wt = new Walkthrough({ title, source: 'ai' })
  if (!plan || !plan.steps) return wt
  for (const step of plan.steps) {
    wt.addStep({
      title: stepSummary(step),
      detail: stepDetail(step),
      action: step,
    })
  }
  return wt
}

function stepSummary(step) {
  switch (step.kind) {
    case 'click': return `Click on ${step.label || step.target || 'element'}`
    case 'type': return `Type "${step.text?.slice(0, 40) || ''}"`
    case 'key': return `Press ${step.combo || step.key || 'key'}`
    case 'scroll': return `Scroll ${step.direction || 'down'}`
    case 'open': return `Open ${step.app || step.url || step.path || 'app'}`
    case 'wait': return `Wait ${step.ms || ''}ms`
    case 'draft': return `Draft: ${step.text?.slice(0, 40) || ''}`
    case 'read': return `Read the screen`
    case 'copy': return `Copy text`
    case 'manual': return step.instruction || 'Manual step'
    default: return step.kind || 'Step'
  }
}

function stepDetail(step) {
  const parts = []
  if (step.label) parts.push(`Target: ${step.label}`)
  if (step.text) parts.push(`Text: ${step.text.slice(0, 100)}`)
  if (step.combo) parts.push(`Keys: ${step.combo}`)
  if (step.url) parts.push(`URL: ${step.url}`)
  if (step.app) parts.push(`App: ${step.app}`)
  if (step.path) parts.push(`Path: ${step.path}`)
  return parts.join('\n')
}
