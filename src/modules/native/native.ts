/**
 * Entry point for everything that only exists in the Android app.
 * Web/PWA builds call isNative() and skip these paths.
 */
import { Capacitor, registerPlugin } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { createCapacitorFileStore, writeVerified, type FileStore } from './file-store'

export const isNative = (): boolean => Capacitor.isNativePlatform()

let dataStore: FileStore
let cacheStore: FileStore
/** App-private files folder (kept until the app is uninstalled or its data is cleared) */
export const getDataStore = (): FileStore => (dataStore = dataStore || createCapacitorFileStore(Directory.Data))
/** App-private cache folder, used for files handed to the share sheet */
export const getCacheStore = (): FileStore => (cacheStore = cacheStore || createCapacitorFileStore(Directory.Cache))

export type ShareResult = { created: boolean; shared: boolean; bytes?: number; error?: string }

/** A backup or export file written to the cache folder and read back */
export type ExportFile = { created: boolean; path?: string; sha256?: string; bytes?: number; error?: string }

/** Write a file to the cache folder (exports/), read it back and check its SHA-256 */
export const writeExportFile = async (filename: string, text: string): Promise<ExportFile> => {
  const path = `exports/${filename.replace(/[^\w.\-]+/g, '_')}`
  try {
    const { sha256, bytes } = await writeVerified(getCacheStore(), path, text)
    return { created: true, path, sha256, bytes }
  } catch (e) {
    return { created: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * Open the Android share sheet for an export file.
 *
 * What it can tell: an error opening the sheet, and sometimes which app was picked.
 * What it cannot tell: whether that app saved the file. The Share plugin reports
 * "canceled" whenever Nomie was not fully covered by the other app, which happens
 * with save dialogs such as "Save to My Files" (device test D12), even when the file
 * was saved. So the result is never used as proof of success or failure.
 */
export const shareExportFile = async (file: ExportFile, title: string): Promise<{ opened: boolean; target?: string; error?: string }> => {
  try {
    const res = await Share.share({ title, files: [await getCacheStore().uri(file.path)] })
    return { opened: true, target: res?.activityType || undefined }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    if (/cancel/i.test(message)) return { opened: true }
    return { opened: false, error: message }
  }
}

type NomieDocumentsPlugin = {
  saveToDocument(options: { source: string; filename: string; mimeType: string }): Promise<{
    saved: boolean
    cancelled: boolean
    name?: string
    bytes?: number
    sha256?: string
    sourceSha256?: string
  }>
}
const NomieDocuments = registerPlugin<NomieDocumentsPlugin>('NomieDocuments')

export type SaveToDocumentResult = { saved: boolean; cancelled?: boolean; name?: string; bytes?: number; error?: string }

/**
 * "Save backup to...": Android's document-creation screen, then a native copy of the
 * verified export file into the chosen document, read back and checked
 * (DocumentSaverPlugin.java). saved is true only when the destination has exactly
 * the bytes Nomie wrote.
 */
export const saveExportFileToDocument = async (file: ExportFile, filename: string, mimeType = 'application/json'): Promise<SaveToDocumentResult> => {
  let res: Awaited<ReturnType<NomieDocumentsPlugin['saveToDocument']>>
  try {
    res = await NomieDocuments.saveToDocument({ source: file.path, filename, mimeType })
  } catch (e) {
    return { saved: false, error: e instanceof Error ? e.message : String(e) }
  }
  if (!res || res.cancelled || !res.saved) return { saved: false, cancelled: true }
  const intact = res.sha256 === file.sha256 && res.sourceSha256 === file.sha256 && res.bytes === file.bytes
  if (!intact) {
    return { saved: false, name: res.name, error: 'The saved copy does not match the backup (different size or checksum). Choose another place and try again.' }
  }
  return { saved: true, name: res.name, bytes: res.bytes }
}

/**
 * Write a verified file to the cache folder and open the Android share sheet
 * (exports such as CSV). created: the file exists and was checked. shared: the share
 * plugin reported a target; see shareExportFile for why that is not proof either way.
 */
export const shareTextFile = async (filename: string, text: string, title = filename): Promise<ShareResult> => {
  const file = await writeExportFile(filename, text)
  if (!file.created) return { created: false, shared: false, error: file.error }
  const shared = await shareExportFile(file, title)
  return { created: true, shared: Boolean(shared.target), bytes: file.bytes, error: shared.error }
}

/** Share a binary file (for example a dashboard image) through the share sheet */
export const shareBinaryFile = async (file: File): Promise<ShareResult> => {
  try {
    const base64: string = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    })
    const path = `exports/${file.name.replace(/[^\w.\-]+/g, '_')}`
    const { uri } = await Filesystem.writeFile({ path, data: base64, directory: Directory.Cache, recursive: true })
    await Share.share({ title: file.name, files: [uri] })
    return { created: true, shared: true }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return { created: false, shared: false, error: /cancel/i.test(message) ? undefined : message }
  }
}
