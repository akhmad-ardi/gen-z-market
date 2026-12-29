import server from '@adonisjs/core/services/server'
import limiter from '@adonisjs/limiter/services/main'
import db from '@adonisjs/lucid/services/db'

export class CookieJar {
  #cookies = new Map<string, string>()

  capture(response: Response) {
    for (const raw of response.headers.getSetCookie()) {
      const [pair] = raw.split(';')
      const eqIdx = pair.indexOf('=')
      if (eqIdx === -1) continue
      const name = pair.slice(0, eqIdx).trim()
      const value = pair.slice(eqIdx + 1).trim()
      if (!value) {
        this.#cookies.delete(name)
      } else {
        this.#cookies.set(name, value)
      }
    }
  }

  header() {
    return Array.from(this.#cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ')
  }
}

export function getServerUrl(): string {
  const address = server.getNodeServer()?.address()
  if (!address || typeof address === 'string') {
    throw new Error('Test HTTP server is not listening on a TCP port')
  }
  const host =
    address.address === '::' || address.address === '0.0.0.0' ? '127.0.0.1' : address.address
  return `http://${host.includes(':') ? `[${host}]` : host}:${address.port}`
}

export async function getWithJar(
  jar: CookieJar,
  path: string,
  headers: Record<string, string> = {}
) {
  const res = await fetch(`${getServerUrl()}${path}`, {
    redirect: 'manual',
    headers: { cookie: jar.header(), ...headers },
  })
  jar.capture(res)
  return res
}

export function extractCsrf(html: string): string {
  const match = html.match(/name=['"]_csrf['"]\s+value=['"]([^'"]+)['"]/)
  if (!match) {
    throw new Error('CSRF input not found in rendered HTML')
  }
  return match[1]
}

export async function getCsrfFrom(jar: CookieJar, path: string): Promise<string> {
  const res = await getWithJar(jar, path)
  return extractCsrf(await res.text())
}

export async function loginAs(email: string, password: string): Promise<CookieJar> {
  const jar = new CookieJar()
  const csrf = await getCsrfFrom(jar, '/login')

  const postRes = await sendForm(jar, 'POST', '/login', csrf, { email, password }, 'text/html')
  jar.capture(postRes)
  return jar
}

export async function sendForm(
  jar: CookieJar,
  method: 'POST' | 'PATCH' | 'DELETE',
  path: string,
  csrf: string,
  fields: Record<string, string> = {},
  accept = 'text/html',
  referer?: string
) {
  const res = await fetch(`${getServerUrl()}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'accept': accept,
      'cookie': jar.header(),
      'referer': `${getServerUrl()}${referer ?? path}`,
    },
    body: new URLSearchParams({ _csrf: csrf, ...fields }).toString(),
  })
  jar.capture(res)
  return res
}

export async function resetTestDbAndLimiter(): Promise<void> {
  await db.from('order_items').delete()
  await db.from('orders').delete()
  await db.from('cart_items').delete()
  await db.from('carts').delete()
  await db.from('products').delete()
  await db.from('categories').delete()
  await db.from('stores').delete()
  await db.from('users').delete()
  await limiter.clear(['memory'])
}
