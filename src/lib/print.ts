import { registerPlugin } from '@capacitor/core'
import { isIosApp } from './device'

const PagePrint = registerPlugin<{ print(o: { title: string }): Promise<void> }>('PagePrint')

/** Imprime l'écran affiché. Dans l'appli iPhone, window.print() ne fait rien : iOS imprime lui-même la page. */
export function printPage(): void {
  if (isIosApp()) void PagePrint.print({ title: document.title }).catch((e: unknown) => console.error(e))
  else window.print()
}
