/**
 * Entry point for everything that only exists in the Android app.
 * Web/PWA builds call isNative() and skip these paths.
 */
import { Capacitor } from '@capacitor/core'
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

/**
 * Write a verified file to the cache folder and open the Android share sheet.
 * created: the file exists and its content was read back and checked.
 * shared: the user picked a target (false when the share sheet was closed).
 */
export const shareTextFile = async (filename: string, text: string, title = filename): Promise<ShareResult> => {
  const store = getCacheStore()
  const path = `exports/${filename.replace(/[^\w.\-]+/g, '_')}`
  let bytes: number
  try {
    ;({ bytes } = await writeVerified(store, path, text))
  } catch (e) {
    return { created: false, shared: false, error: e instanceof Error ? e.message : String(e) }
  }
  try {
    await Share.share({ title, files: [await store.uri(path)] })
    return { created: true, shared: true, bytes }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return { created: true, shared: false, bytes, error: /cancel/i.test(message) ? undefined : message }
  }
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
