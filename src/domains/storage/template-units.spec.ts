/**
 * Installing a template on the default Imperial setting (ready build review): trackers that the
 * template's Also include amounts or goals refer to keep the template's units, so its numbers
 * stay right. Before, #protein became oz while Eggs still added #protein(12) and the goal said
 * 120: 12 oz of protein per egg tap. Run log's 20 km a week became 20 miles.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { TemplateToImport } from './storage-export.helper'
import { Template } from '../templates/templates-utils'

const load = (name: string) => new Template(JSON.parse(readFileSync(`public/templates/${name}-template.json`, 'utf8')))

describe('template units on Imperial', () => {
  it('Protein & water: #protein stays in grams, like the amounts its foods add and its goal', () => {
    const files: any = TemplateToImport(load('protein-water'), false).files
    expect(files['trackers.json'].protein.uom).toBe('gram')
    expect(files['goals.json'].find((g: any) => g.tag === '#protein').target).toBe(120)
  })
  it('Run log: #run keeps the distance its weekly goal is in', () => {
    const t: any = TemplateToImport(load('run-log'), false).files['trackers.json']
    expect(JSON.stringify(t.run.exercise || {})).not.toMatch(/mi/)
  })
  it('on Metric nothing changes', () => {
    expect((TemplateToImport(load('protein-water'), true).files as any)['trackers.json'].protein.uom).toBe('gram')
  })
})
