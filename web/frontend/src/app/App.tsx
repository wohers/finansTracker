import { BrowserRouter } from 'react-router-dom'

import { QueryProvider } from './providers'
import { Router } from './routes/Router'
import { PwaStatusToasts } from '@/widgets/pwa/PwaStatusToasts'

function App() {
  return (
    <QueryProvider>
      <BrowserRouter>
        <Router />
      </BrowserRouter>
      <PwaStatusToasts />
    </QueryProvider>
  )
}

export default App
