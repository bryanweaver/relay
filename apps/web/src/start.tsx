import { createRoot } from 'react-dom/client'
import { App } from './App'
import { integrity } from '../../../packages/domain/replay'
import './style.css'

const root = createRoot(document.getElementById('root')!)
void integrity().then((hashes) => root.render(<App hashes={hashes} />))
