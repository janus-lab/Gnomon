import { AppVersion } from "../../modules/app-version/app-version"
import { cleanTemplateTracker, exerciseInUnits } from '../templates/template-routines'
import type { IPeople, ITrackers } from "../../modules/import/import"
import TrackerClass from "../../modules/tracker/TrackerClass"
import type AwardConfig from "../awards/helpers/award.class"
import type { UniboardType } from "../board/UniboardStore"
import type { ContextType } from "../context/context-class"
import type { PointerType } from "../pointers/pointer-class"
import type { DashboardClass } from "../dashboard2/dashboard-class"
import type { GoalType } from "../goals/goal-class"
import type { PivotType } from "../analytics/pivot-class"
import type { ILocation } from "../locations/LocationClass"
import type { PluginType } from "../plugins/plugin-helpers"
import { convertTrackerValue, Template } from "../templates/templates-utils"

export type StorageBackupType = {
  version: string,
  created: string,
  files: {
    "awards.json"?: Array<AwardConfig>,
    "boards.json"?: Array<UniboardType>,
    "dashboards.json"?: Array<DashboardClass>,
    "goals.json"?: Array<GoalType>,
    "pivots.json"?: Array<PivotType>,
    "trackers.json"?: ITrackers,
    "people.json"?: IPeople,
    "context.json"?: Array<ContextType>,
    "pointers.json"?: Array<PointerType>,
    "locations.json"?: Array<ILocation>,
    "plugins.json"?: Array<PluginType>
  }
}

/** Tags (lowercase, no #) that a template's includes or goals give a number for */
export const templateReferencedTags = (template: Template): Set<string> => {
  const tags = new Set<string>()
  for (const t of template.trackables || []) {
    const include = (t as any)?.tracker?.include
    if (typeof include === 'string') for (const m of include.matchAll(/#([^\s#@+(),]+)\(/g)) tags.add(m[1].toLowerCase())
  }
  for (const g of (template.goals || []) as Array<any>) if (g && typeof g.tag === 'string') tags.add(g.tag.replace(/^#/, '').toLowerCase())
  return tags
}

export const TemplateToImport = (template:Template, useMetric:boolean = false):StorageBackupType => {
  let trackers:ITrackers = {};
  let people:IPeople = {};
  // Trackers the template's numbers refer to (Also include amounts like #protein(12), goal
  // targets): they keep the template's units, or the numbers would be in the other unit (on the
  // default Imperial setting Eggs recorded 12 oz of protein and the goal became 120 oz a day;
  // Run log's 20 km a week became 20 miles)
  const referenced = templateReferencedTags(template)
  template.trackables.filter(t=>t.type=='tracker').forEach((t)=>{
    const clean = cleanTemplateTracker({ ...(t.tracker as any) })
    if (referenced.has(`${t.tracker.tag}`.toLowerCase())) {
      trackers[t.tracker.tag] = new TrackerClass(clean);
      return
    }
    // No running Timer state or exercise history date; Exercise trackers in the phone's units
    const tracker = exerciseInUnits(clean, useMetric);
    trackers[t.tracker.tag] = convertTrackerValue(new TrackerClass(tracker), useMetric);
  })
  return {
    version:AppVersion,
    created: new Date().toJSON(),
    files: {
      "trackers.json": trackers,
      "people.json": people,
      "context.json": template.trackables.filter(t=>t.type == 'context').map(t=>t.ctx),
      "pointers.json": template.trackables.filter(t=>t.type == 'pointer').map(t=>t.ptr),
      "goals.json": template.goals,
      "pivots.json": template.pivots,
      "dashboards.json": template.dashboards,
      "boards.json": template.boards,
      "locations.json": template.locations,
      "plugins.json": template.plugins
    }
  }
}