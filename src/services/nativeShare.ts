import { Capacitor } from '@capacitor/core'

/**
 * Appli Android native (Capacitor) : la page ne sait ni partager un fichier ni le télécharger (la WebView ignore
 * navigator.share et les liens de téléchargement). On écrit le fichier dans le cache de l'appli, puis on ouvre le menu
 * « Partager » d'Android (Drive, WhatsApp, mail…). Ailleurs (site, appli Play), rien : undefined.
 */
export async function shareFileNatively(file: File, title: string, text?: string): Promise<'partage' | 'annule' | undefined> {
  if (!Capacitor.isNativePlatform()) return undefined
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')])
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  const { uri } = await Filesystem.writeFile({ path: file.name, data: btoa(binary), directory: Directory.Cache })
  try {
    await Share.share({ title, ...(text ? { text } : {}), files: [uri], dialogTitle: title })
    return 'partage'
  } catch (e) {
    // Menu fermé sans choisir d'appli : rien n'a été envoyé.
    if (/cancel/i.test(e instanceof Error ? e.message : String(e))) return 'annule'
    throw e
  }
}

/**
 * Un message texte (relance d'un prêt) : menu « Partager » d'Android dans l'appli, du navigateur sur le site,
 * sinon le texte est copié. 'copie' : à coller soi-même dans un message.
 */
export async function shareMessage(text: string, title: string): Promise<'partage' | 'annule' | 'copie' | undefined> {
  try {
    if (Capacitor.isNativePlatform()) {
      const { Share } = await import('@capacitor/share')
      await Share.share({ text, dialogTitle: title })
      return 'partage'
    }
    if (navigator.share) {
      await navigator.share({ text })
      return 'partage'
    }
  } catch (e) {
    if ((e instanceof DOMException && e.name === 'AbortError') || /cancel/i.test(e instanceof Error ? e.message : String(e)))
      return 'annule'
  }
  try {
    await navigator.clipboard.writeText(text)
    return 'copie'
  } catch {
    return undefined
  }
}
