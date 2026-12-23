import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider, createRouter } from '@tanstack/react-router'

import './styles.css'
import { routeTree } from './routeTree.gen'

// Dhan partner login returns with ?dhan_login=ok|error&msg=... . Capture it before
// the router boots/redirects (which would otherwise drop the query string) and
// hand it to RootLayout via sessionStorage.
if (typeof window !== 'undefined') {
  const bootSearch = new URLSearchParams(window.location.search)
  const dhan = bootSearch.get('dhan_login')
  if (dhan) {
    try {
      sessionStorage.setItem('ap_dhan_login_result', JSON.stringify({ result: dhan, msg: bootSearch.get('msg') || '' }))
    } catch {
      /* ignore */
    }
    bootSearch.delete('dhan_login')
    bootSearch.delete('msg')
    const rest = bootSearch.toString()
    window.history.replaceState(null, '', window.location.pathname + (rest ? '?' + rest : '') + window.location.hash)
  }
}

// Backward compatibility: old bookmarks / OAuth redirects may still use hash URLs
// such as /#/admin/dashboard. Translate them to clean history-API paths before the
// TanStack Router boots so every legacy link keeps opening the same page.
if (typeof window !== 'undefined' && window.location.hash.startsWith('#/')) {
  const raw = window.location.hash.slice(1)
  const [hashPath, hashQuery] = raw.split('?')
  const search = new URLSearchParams(window.location.search)
  if (hashQuery) {
    new URLSearchParams(hashQuery).forEach((value, key) => search.set(key, value))
  }
  const qs = search.toString()
  window.history.replaceState(null, '', (hashPath || '/') + (qs ? '?' + qs : ''))
}

const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
  scrollRestoration: true,
  trailingSlash: 'never',
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
