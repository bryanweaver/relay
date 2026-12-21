// The globe is the focal point: start it first, then everything around it.
import { bootEarth } from './boot'
import { route } from './navigation'

if (
  window.WebGL2RenderingContext &&
  route().view === 'operations' &&
  !matchMedia('(prefers-reduced-motion: reduce)').matches
) {
  void bootEarth()
  void import('./Globe')
}
void import('./start')
