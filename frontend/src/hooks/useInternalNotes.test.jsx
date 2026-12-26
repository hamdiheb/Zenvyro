import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInternalNote, listInternalNotes } from '../api/notesApi.js'
import { buildThreadTimeline } from '../utils/threadTimeline.js'
import { useInternalNotes } from './useInternalNotes.js'

// #221: notes of the open conversation only, live notes once, and unsent text that survives an error.

vi.mock('../api/notesApi.js', () => ({ createInternalNote: vi.fn(), listInternalNotes: vi.fn() }))

const buildNote = (id, minute, conversationId = 'one') => ({
  id,
  conversationId,
  body: id,
  createdAt: `2027-03-15T10:${String(minute).padStart(2, '0')}:00Z`,
})
const readIds = (result) => result.current.notes.map((note) => note.id)

beforeEach(() => {
  createInternalNote.mockReset()
  listInternalNotes.mockReset().mockResolvedValue({ notes: [], nextCursor: null })
})

describe('useInternalNotes', () => {
  it('loads every page and keeps a live note once', async () => {
    listInternalNotes.mockImplementation(async (_id, { cursor }) =>
      cursor ? { notes: [buildNote('a', 1)], nextCursor: null } : { notes: [buildNote('b', 2)], nextCursor: 'older' },
    )
    const { result } = renderHook(() => useInternalNotes('one'))
    await waitFor(() => expect(readIds(result)).toEqual(['a', 'b']))

    act(() => result.current.appendNote(buildNote('c', 3)))
    act(() => result.current.appendNote(buildNote('c', 3)))
    act(() => result.current.appendNote(buildNote('elsewhere', 4, 'two')))
    expect(readIds(result)).toEqual(['a', 'b', 'c'])
  })

  it('never shows a note saved late in the conversation opened meanwhile', async () => {
    let answerCreate
    createInternalNote.mockReturnValue(new Promise((resolve) => { answerCreate = resolve }))
    const { result, rerender } = renderHook(({ id }) => useInternalNotes(id), { initialProps: { id: 'one' } })
    act(() => result.current.setDraftText('for one'))
    let saving
    act(() => { saving = result.current.addNote('for one') })

    rerender({ id: 'two' })
    act(() => result.current.setDraftText('for two'))
    await act(async () => { answerCreate({ note: buildNote('late', 5) }); await saving })

    expect(readIds(result)).toEqual([])
    expect(result.current.draftText).toBe('for two')
  })

  it('keeps the text when saving fails and clears it when it works', async () => {
    const { result } = renderHook(() => useInternalNotes('one'))
    act(() => result.current.setDraftText('Call them back'))
    createInternalNote.mockRejectedValueOnce(new Error('offline'))
    await act(async () => { await expect(result.current.addNote('Call them back')).rejects.toThrow('offline') })
    expect(result.current.draftText).toBe('Call them back')

    createInternalNote.mockResolvedValueOnce({ note: buildNote('saved', 6) })
    await act(async () => { await result.current.addNote('Call them back') })
    expect(result.current.draftText).toBe('')
    expect(readIds(result)).toEqual(['saved'])
  })

  it('says when the notes could not be loaded', async () => {
    listInternalNotes.mockRejectedValue(new Error('down'))
    const { result } = renderHook(() => useInternalNotes('one'))
    await waitFor(() => expect(result.current.hasLoadFailed).toBe(true))
  })
})

describe('buildThreadTimeline', () => {
  const messages = [buildNote('message', 10)]
  const notes = [buildNote('old', 1), buildNote('new', 20)]
  const readTimeline = (hasOlderMessages) =>
    buildThreadTimeline(messages, notes, { hasOlderMessages }).map((entry) => `${entry.kind}:${entry.id}`)

  it('orders messages and notes together, and holds back notes older than the loaded messages', () => {
    expect(readTimeline(false)).toEqual(['note:old', 'message:message', 'note:new'])
    expect(readTimeline(true)).toEqual(['message:message', 'note:new'])
  })
})
