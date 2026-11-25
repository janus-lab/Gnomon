import fileDownload from 'js-file-download'
import { isNative, shareBinaryFile, shareTextFile } from '../native/native'

/**
 * Save a file. Web: a browser download. Android: a verified file and the share
 * sheet (blob downloads do nothing in the Android WebView).
 */
function download(filename, content, type) {
  if (isNative() && typeof content === 'string') {
    shareTextFile(filename, content).then((r) => {
      if (!r.created) console.error('Could not create', filename, r.error)
    })
    return
  }
  fileDownload(content, filename)
}

/** Resolves null when the picker is closed without choosing a file */
export const selectFile = async (
  fileTypes: string
): Promise<{
  data: any
  file: File
} | null> => {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.accept = fileTypes
    input.type = 'file'
    input.id = 'file-uploader'
    input.addEventListener('change', change)
    input.addEventListener('cancel', () => {
      input.remove()
      resolve(null)
    })
    input.style.height = '0px'
    input.style.width = '0px'
    input.style.overflow = 'hidden'
    input.style.position = 'absolute'
    input.style.bottom = '-300px'
    document.body.appendChild(input)
    input.click()

    const readFile = (file: File) => {
      input.remove()
      let reader = new FileReader()
      try {
        reader.onload = async (theFile: any) => {
          let fileData = theFile.target.result
          const uploaded: any = { data: null, file: null }
          uploaded.data = fileData
          uploaded.file = file
          resolve(uploaded)
          input.remove()
        }
        reader.readAsText(file)
      } catch (e) {
        alert(e.message)
      }
    }

    function change(evt: any) {
      let files = evt.target.files
      readFile(files[0])
    }
  })
}

export default {
  csv(filename = 'download.csv', content) {
    const type = 'text/csv'
    filename = filename.search('.json') == -1 ? `${filename}.csv` : filename
    download(filename, content, type)
  },
  // jsonpack(filename = 'download.json', content) {
  //   let packed = {
  //     jsonpack: true,
  //     content: jsonpack.pack(content),
  //   }
  //   download(filename, JSON.stringify(packed), 'text/json')
  // },
  json(filename = 'download.json', content) {
    // Converting to string if not already
    if (typeof content == 'object') {
      content = JSON.stringify(content)
    }
    filename = filename.search('.json') == -1 ? `${filename}.json` : filename
    download(filename, content, 'text/json')
  },
  text(filename = 'download.json', content) {
    const type = 'text/plain'
    download(filename, content, type)
  },
  file(file: File) {
    if (isNative()) {
      shareBinaryFile(file)
      return
    }
    const url = window.URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', file.name);
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  },
}
