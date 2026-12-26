import edge from 'edge.js'
import { addCollection, edgeIconify } from 'edge-iconify'
import lucideIcons from '@iconify-json/lucide/icons.json' with { type: 'json' }

edge.use(edgeIconify)
addCollection(lucideIcons)

edge.global('formatRupiah', (value: number | bigint | string | null | undefined) => {
  const num = Number(value ?? 0)
  return `Rp ${Number.isFinite(num) ? num.toLocaleString('id-ID') : '0'}`
})
