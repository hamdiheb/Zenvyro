import { addInternalNote, listInternalNotes } from '../services/internalNotesService.js'

// Staff only (#221). The author is always the signed-in person, never taken from the request.
export function createInternalNotesController({ realtimePublisher }) {
  return {
    async createNote(request, response) {
      const note = await addInternalNote({
        businessId: request.authenticatedUser.businessId,
        conversationId: request.params.conversationId,
        authorUserId: request.authenticatedUser.id,
        body: request.validatedBody.body,
        realtimePublisher,
      })
      response.status(201).json({ note })
    },

    async listNotes(request, response) {
      const page = await listInternalNotes({
        businessId: request.authenticatedUser.businessId,
        conversationId: request.params.conversationId,
        filters: request.validatedQuery,
      })
      response.status(200).json(page)
    },
  }
}
