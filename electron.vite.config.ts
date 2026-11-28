import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

/**
 * The renderer's CSP has no inline scripts in production. In development,
 * React Refresh injects its own inline module preamble.
 */
function csp(): Plugin {
  return {
    name: 'jellyfin-csp',
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        const scriptSrc = context.server ? "'self' 'unsafe-inline'" : "'self'"
        return html.replace('__SCRIPT_SRC__', scriptSrc)
      }
    }
  }
}

export default defineConfig({
  main: {
    // Bundle ws into the main process. It is small, has no required native
    // dependencies, and then the WebSocket client cannot be lost if the
    // packaged node_modules layout changes.
    plugins: [externalizeDepsPlugin({ exclude: ['ws'] })],
    resolve: {
      alias: { '@shared': resolve('src/shared') }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: { '@shared': resolve('src/shared') }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react(), csp()],
    build: { minify: true }
  }
})
