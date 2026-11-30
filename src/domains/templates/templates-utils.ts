
import type { PopMenuButton } from "../../components/pop-menu/usePopmenu"
import { AppVersion } from "../../modules/app-version/app-version"
import nid from "../../modules/nid/nid"
import TrackerClass from "../../modules/tracker/TrackerClass"
import type { ITracker } from "../../modules/tracker/TrackerClass"
import type { UniboardType } from "../board/UniboardStore"
import type { DashboardClass } from "../dashboard2/dashboard-class"
import type { GoalClass } from "../goals/goal-class"
import type { PivotClass } from "../analytics/pivot-class"
import type { StorageBackupType } from "../storage/storage-export.helper"
import type { Trackable } from "../trackable/Trackable.class"
import { UOMClass } from "../uom/uom.class"
import type { ILocation } from "../locations/LocationClass"
import type { PluginType } from "../plugins/plugin-helpers"
import { cleanTemplateTracker, normalizeTemplateRoutines, type TemplateRoutine } from "./template-routines"



export type TemplateType = {
  id: string
  name: string
  description?: string
  author?: string
  version?: string
  trackables: Array<Trackable>
  goals: Array<GoalClass>
  pivots: Array<PivotClass>
  boards: Array<UniboardType>
  dashboards: Array<DashboardClass>
  locations: Array<ILocation>
  plugins: Array<PluginType>
  /** Workout routines (exercise.json shape), their trackers in `trackables` (template-routines.ts) */
  routines?: Array<TemplateRoutine>
}

/* `Template` is a class that represents a template for a user's data */
export class Template {
  type: string = 'template';
  id: string
  name: string
  description?: string
  author?: string
  version?: string
  trackables: Array<Trackable>
  goals: Array<GoalClass>
  pivots: Array<PivotClass>
  boards: Array<UniboardType>
  dashboards: Array<DashboardClass>
  locations: Array<ILocation>
  plugins: Array<PluginType>
  routines: Array<TemplateRoutine>
  constructor(starter?:TemplateType) {
    let base:any = starter || {};
    this.id = base.id || nid();
    this.name = base.name || ``;
    this.description = base.description;
    this.author = base.author;
    this.version = base.version || AppVersion;
    this.trackables = base.trackables ? base.trackables : [];
    this.goals = base.goals ? base.goals : [];
    this.pivots = base.pivots ? base.pivots : [];
    this.boards = base.boards ? base.boards : [];
    this.dashboards = base.dashboards ? base.dashboards : [];
    this.locations = base.locations ? base.locations : [];
    this.plugins = base.plugins ? base.plugins : [];
    this.routines = normalizeTemplateRoutines(base.routines);
  }

  /** Stored and downloaded form: a Timer's running state never goes into a template */
  get asObject() {
    const obj = JSON.parse(JSON.stringify(this));
    obj.trackables = (obj.trackables || []).map((t: any) => (t && t.type === 'tracker' && t.tracker ? { ...t, tracker: cleanTemplateTracker(t.tracker) } : t));
    return obj;
  }
}

export const convertTrackerValue = (tracker:TrackerClass, useMetric:boolean):TrackerClass=>{
    const uom = new UOMClass(tracker.uom)
    const userSystem = useMetric ? 'metric' : 'imperial'
    if (uom.system !== userSystem && uom.system !== 'both') {
      tracker.uom = uom.convertTo(userSystem).id
      tracker.default = uom.convertValueTo(tracker.default || 0, userSystem)
    }
    return new TrackerClass(tracker);
}

export interface TemplateRef extends PopMenuButton {
  url: string
  /** Shown under the name in Available */
  description?: string
  group?: 'Body' | 'Mind' | 'Life'
}

/** Built-in templates (public/templates, inside the app: offline and read-only) */
export const templateRefs: Array<TemplateRef> = [
  { group: 'Body', title: '🏋️ Push · Pull · Legs', url: '/templates/push-pull-legs-template.json', description: 'A 3-day strength split: 12 exercises, 3 workout routines, weekly minutes and progress charts' },
  { group: 'Body', title: '🪑 Desk reset', url: '/templates/desk-reset-template.json', description: 'A 10-minute routine that undoes sitting, with a stiffness trend' },
  { group: 'Body', title: '🏃 Run log', url: '/templates/run-log-template.json', description: 'Runs, rides and strides, effort after each run, and resting heart rate as your fitness trend' },
  { group: 'Body', title: '🍳 Protein & water', url: '/templates/protein-water-template.json', description: 'One tap per food and the protein total adds itself up' },
  { group: 'Mind', title: '🌙 Sleep & caffeine lab', url: '/templates/sleep-caffeine-template.json', description: 'Caffeine in mg from every cup, time since the last one, and how you slept' },
  { group: 'Mind', title: '🤕 Headache detective', url: '/templates/headache-detective-template.json', description: 'Pain, possible triggers and a monthly painkiller limit' },
  { group: 'Mind', title: '🎯 Deep work', url: '/templates/deep-work-template.json', description: 'Focus timers, what pulls you away, and a daily deep-work goal' },
  { group: 'Mind', title: '🤔 ADHD', url: '/templates/adhd-template.json', description: 'Journal and track ADHD symptoms' },
  { group: 'Mind', title: '😵‍💫 Mood', url: '/templates/mood-template.json', description: 'Mood, motivation, stress and anxiety, with a mood goal' },
  { group: 'Life', title: '🍷 Mindful drinking', url: '/templates/mindful-drinking-template.json', description: 'Standard drinks, not "drinks": a weekly limit and alcohol-free days' },
  { group: 'Life', title: '💸 Spending leaks', url: '/templates/spending-leaks-template.json', description: 'The small spends that add up, with a running total and a "worth it?" verdict' },
  { group: 'Life', title: '🔁 When did I last…?', url: '/templates/when-did-i-last-template.json', description: 'Sheets, plants, haircut, calling family: how long ago, on one screen' },
  { group: 'Life', title: '💝 Self Care', url: '/templates/care-template.json', description: 'Everyday self-care basics' },
  { group: 'Life', title: '🔴 Period', url: '/templates/period-template.json', description: 'Privately track your period' },
]
