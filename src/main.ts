import './style.css'
import { renderPlay } from './play'
import { LINES, type LineId } from './game/data'

const app = document.querySelector<HTMLDivElement>('#app')!

type Page = (app: HTMLElement) => void | (() => void)

const routes: Record<string, Page> = {
  '#/play': (app) => renderPlay(app, 'driver'),
  '#/ride': (app) => renderPlay(app, 'passenger'),
}
// every line can be driven (#/play/<line>) or ridden (#/ride/<line>)
for (const id of Object.keys(LINES) as LineId[]) {
  routes[`#/play/${id}`] = (app) => renderPlay(app, 'driver', id)
  routes[`#/ride/${id}`] = (app) => renderPlay(app, 'passenger', id)
}

let cleanup: void | (() => void)

function route() {
  cleanup?.()
  const render = routes[location.hash] ?? routes['#/play'] // no sign-in: open straight into the game
  cleanup = render(app)
  if (!app.querySelector('.game')) app.querySelector<HTMLInputElement>('input')?.focus() // not the game's join box: keys drive the train
}

window.addEventListener('hashchange', route)
route()
