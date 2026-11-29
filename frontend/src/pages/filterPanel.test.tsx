// FR-310 필터 패널 항목(작품·인물·기준 역과 도보 시간)과 FR-311 미리 채우기 (#159, TC-10)
// 고른 값이 API-014 요청 본문(conditions)에 그대로 들어가는지, 빼면 빠지는지 본다.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.tsx'
import { api, ApiError } from '../api/client.ts'
import { NOTICE_VERSION } from '../api/notice.ts'
import { EMPTY_FILTERS, type Filters, type QueryResponse } from '../api/query.ts'
import { MOCK_PERSONS } from '../mocks/handlers/works.ts'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

/** 질문 없이 필터 패널을 연다 */
async function openPanel() {
  renderAt('/ask')
  fireEvent.click(await screen.findByRole('button', { name: 'AI 없이 필터로 찾기' }))
  return screen.findByRole('form', { name: '필터로 찾기' })
}

/** 이름을 입력하고 후보 목록에서 고른다 */
async function pick(panel: HTMLElement, label: '작품' | '인물', q: string, option: RegExp) {
  fireEvent.change(within(panel).getByRole('searchbox', { name: `${label} 찾기` }), { target: { value: q } })
  const list = await within(panel).findByRole('list', { name: `${label} 후보` })
  fireEvent.click(within(list).getByRole('button', { name: option }))
}

/** 이 조건으로 찾기를 누르고 API-014에 보낸 conditions를 돌려준다 */
async function searchConditions(panel: HTMLElement, post: { mock: { calls: unknown[][] } }) {
  fireEvent.click(within(panel).getByRole('button', { name: '이 조건으로 찾기' }))
  await waitFor(() => expect(post.mock.calls.some((c) => c[0] === '/search')).toBe(true))
  const call = post.mock.calls.filter((c) => c[0] === '/search').at(-1)!
  return (call[1] as { conditions: Filters }).conditions
}

const HA = MOCK_PERSONS.find((p) => p.name === '하정우')!

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('cineloca:notice', JSON.stringify(NOTICE_VERSION))
})
afterEach(() => vi.restoreAllMocks())

describe('필터 패널 작품·인물 (FR-310)', () => {
  it('작품명을 입력하면 후보를 보여 주고, 고른 작품을 works에 넣는다', async () => {
    const post = vi.spyOn(api, 'post')
    const panel = await openPanel()
    await pick(panel, '작품', '1987', /^1987 · 2017$/)
    expect(within(within(panel).getByRole('list', { name: '고른 작품' })).getByText('1987')).toBeTruthy()
    const c = await searchConditions(panel, post)
    expect(c.works).toEqual([{ id: '6', name: '1987' }])
  })

  it('인물은 API-026 후보를 대표 작품과 함께 보여 주고, id를 문자열로 persons에 넣는다', async () => {
    const get = vi.spyOn(api, 'get')
    const post = vi.spyOn(api, 'post')
    const panel = await openPanel()
    await pick(panel, '인물', '하정', new RegExp(`^하정우 · ${HA.work}$`))
    expect(get.mock.calls.some((c) => String(c[0]).startsWith('/persons?'))).toBe(true)
    const c = await searchConditions(panel, post)
    expect(c.persons).toEqual([{ id: String(HA.id), name: '하정우' }])
    expect(await screen.findByRole('heading', { name: /촬영지 \d+곳/ })).toBeTruthy()
  })

  it('작품·인물을 여러 개 고르고, ×로 하나만 뺄 수 있다', async () => {
    const post = vi.spyOn(api, 'post')
    const panel = await openPanel()
    await pick(panel, '작품', '1987', /^1987/)
    await pick(panel, '작품', '공작', /^공작/)
    await pick(panel, '인물', '하정우', /^하정우/)
    fireEvent.click(within(panel).getByRole('button', { name: '작품 1987 빼기' }))
    fireEvent.click(within(panel).getByRole('button', { name: '인물 하정우 빼기' }))
    const c = await searchConditions(panel, post)
    expect(c.works.map((w) => w.name)).toEqual(['공작'])
    expect(c.persons).toEqual([])
  })

  it('이미 고른 값은 후보에서 빼고, 맞는 이름이 없으면 그렇게 알린다', async () => {
    const panel = await openPanel()
    await pick(panel, '작품', '1987', /^1987/)
    fireEvent.change(within(panel).getByRole('searchbox', { name: '작품 찾기' }), { target: { value: '1987' } })
    expect(await within(panel).findByText('맞는 작품이 없어요.')).toBeTruthy()
  })

  it('후보 입력 중 Enter는 검색을 보내지 않고 첫 후보를 고른다', async () => {
    const post = vi.spyOn(api, 'post')
    const panel = await openPanel()
    const box = within(panel).getByRole('searchbox', { name: '인물 찾기' })
    fireEvent.change(box, { target: { value: '하정우' } })
    await within(panel).findByRole('list', { name: '인물 후보' })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(within(panel).getByRole('button', { name: '인물 하정우 빼기' })).toBeTruthy()
    expect(post.mock.calls.some((c) => c[0] === '/search')).toBe(false)
  })

  it('인물 후보를 불러오지 못하면 알린다', async () => {
    const real = api.get.bind(api)
    vi.spyOn(api, 'get').mockImplementation((path: string, ...rest) =>
      path.startsWith('/persons') ? Promise.reject(new ApiError(503, 'DB_UNAVAILABLE', 'x')) : real(path, ...rest),
    )
    const panel = await openPanel()
    fireEvent.change(within(panel).getByRole('searchbox', { name: '인물 찾기' }), { target: { value: '하정우' } })
    expect(await within(panel).findByText(/인물 후보를 불러오지 못했어요/)).toBeTruthy()
  })
})

describe('필터 패널 기준 역과 도보 시간 (FR-310)', () => {
  it('역을 고르면 도보 10분이 기본이고, anchor·travel로 보낸다', async () => {
    const post = vi.spyOn(api, 'post')
    const panel = await openPanel()
    const walk = within(panel).getByRole('combobox', { name: '도보 시간' }) as HTMLSelectElement
    expect(walk.disabled).toBe(true) // 기준이 없으면 도보 시간도 없다
    const station = within(panel).getByRole('combobox', { name: '기준 역' }) as HTMLSelectElement
    await waitFor(() => expect(within(station).getByRole('option', { name: '서면' })).toBeTruthy())
    fireEvent.change(station, { target: { value: '119' } })
    expect(walk.disabled).toBe(false)
    expect(walk.value).toBe('walk:10')
    expect(within(walk).getAllByRole('option').map((o) => o.textContent)).toEqual(['도보 5분', '도보 10분', '도보 15분', '도보 20분'])
    const c = await searchConditions(panel, post)
    expect(c.anchor).toEqual({ type: 'station', ref: { id: '119', name: '서면' } })
    expect(c.travel).toEqual({ mode: 'walk', max_min: 10 })
  })

  it('도보 시간을 바꾸고, 역을 선택 안 함으로 되돌리면 둘 다 뺀다', async () => {
    const post = vi.spyOn(api, 'post')
    const panel = await openPanel()
    const station = within(panel).getByRole('combobox', { name: '기준 역' })
    await waitFor(() => expect(within(station).getByRole('option', { name: '남포' })).toBeTruthy())
    fireEvent.change(station, { target: { value: '111' } })
    fireEvent.change(within(panel).getByRole('combobox', { name: '도보 시간' }), { target: { value: 'walk:20' } })
    let c = await searchConditions(panel, post)
    expect(c.travel).toEqual({ mode: 'walk', max_min: 20 })
    fireEvent.change(station, { target: { value: '' } })
    c = await searchConditions(panel, post)
    expect(c.anchor).toBeNull()
    expect(c.travel).toBeNull()
  })
})

describe('AI가 실패해 패널이 열릴 때 새 항목도 미리 채운다 (FR-311)', () => {
  it('작품·인물·기준 역·도보 시간을 AI가 뽑은 값으로 채우고, 그대로 검색한다', async () => {
    const post = vi.spyOn(api, 'post')
    renderAt('/ask')
    fireEvent.change(await screen.findByRole('textbox', { name: '질문' }), { target: { value: 'AI 장애 시험 하정우 1987 서면역에서 걸어서 15분' } })
    fireEvent.click(screen.getByRole('button', { name: '묻기' }))
    const panel = await screen.findByRole('form', { name: '필터로 찾기' })
    expect(within(within(panel).getByRole('list', { name: '고른 작품' })).getByText('1987')).toBeTruthy()
    expect(within(within(panel).getByRole('list', { name: '고른 인물' })).getByText('하정우')).toBeTruthy()
    await waitFor(() => expect((within(panel).getByRole('combobox', { name: '기준 역' }) as HTMLSelectElement).value).toBe('119'))
    expect((within(panel).getByRole('combobox', { name: '도보 시간' }) as HTMLSelectElement).value).toBe('walk:15')
    const c = await searchConditions(panel, post)
    expect(c).toMatchObject({
      works: [{ id: '6', name: '1987' }],
      persons: [{ id: String(HA.id), name: '하정우' }],
      anchor: { type: 'station', ref: { id: '119', name: '서면' } },
      travel: { mode: 'walk', max_min: 15 },
    })
  })

  it('역이 아닌 기준(장소)·도시철도 조건도 그대로 두고 보여 주며, 빼기로 뺄 수 있다', async () => {
    const prefill: Filters = {
      ...EMPTY_FILTERS,
      anchor: { type: 'place', ref: { id: '4', name: '영도대교' } },
      travel: { mode: 'subway', max_min: 20 },
    }
    const real = api.post.bind(api)
    const post = vi.spyOn(api, 'post').mockImplementation((path: string, ...rest) =>
      path === '/query'
        ? Promise.resolve({ ...({} as QueryResponse), status: 'ai_unavailable', session_id: 's1', notices: [], chips: [], relaxed: [], total: 0, hits: [], filter_panel: prefill, sources: [], masked: false, unknown: [], summary: [], ai_generated: false, choices: [] } as never)
        : real(path, ...rest),
    )
    renderAt('/ask')
    fireEvent.change(await screen.findByRole('textbox', { name: '질문' }), { target: { value: '영도대교에서 지하철로 20분' } })
    fireEvent.click(screen.getByRole('button', { name: '묻기' }))
    const panel = await screen.findByRole('form', { name: '필터로 찾기' })
    expect(within(panel).getByText(/기준: 영도대교/)).toBeTruthy()
    const walk = within(panel).getByRole('combobox', { name: '도보 시간' }) as HTMLSelectElement
    expect(walk.value).toBe('subway:20')
    expect(within(walk).getByRole('option', { name: '도시철도 20분' })).toBeTruthy()
    let c = await searchConditions(panel, post)
    expect(c.anchor).toEqual(prefill.anchor)
    expect(c.travel).toEqual(prefill.travel)
    fireEvent.click(within(panel).getByRole('button', { name: '빼기' }))
    c = await searchConditions(panel, post)
    expect(c.anchor).toBeNull()
    expect(c.travel).toBeNull()
  })
})
