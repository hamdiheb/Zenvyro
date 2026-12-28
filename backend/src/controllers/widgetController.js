import {
  getWidgetSettings,
  startWidgetSessionForWidgetKey,
  getWidgetConversationWithRecentMessages,
  listWidgetMessagesAfterSequence,
  postVisitorMessageToWidgetConversation,
} from '../services/widgetSessionService.js'
import { getHelpArticle, listHelpArticles } from '../services/widgetHelpCenterService.js'
import { rateWidgetConversation } from '../services/conversationRatingService.js'

// The widget is embedded on other websites, so these handlers never read the staff session cookie.
// The publisher is passed to the services, which publish after their commit. Controllers never publish.
export function createWidgetController({ realtimePublisher }) {
  return {
    async getWidgetSettings(request, response) {
      response.status(200).json(await getWidgetSettings(request.validatedQuery))
    },

    async listHelpArticles(request, response) {
      const articles = await listHelpArticles({ ...request.validatedQuery, browserLanguageHeader: request.get('accept-language') })
      response.status(200).json({ articles })
    },

    async getHelpArticle(request, response) {
      const article = await getHelpArticle({ ...request.validatedQuery, articleId: request.params.articleId })
      response.status(200).json({ article })
    },

    async startWidgetSession(request, response) {
      const widgetSession = await startWidgetSessionForWidgetKey({
        widgetKey: request.validatedBody.widgetKey,
        embedOrigin: request.validatedBody.embedOrigin,
        visitorName: request.validatedBody.visitorName,
        visitorEmail: request.validatedBody.visitorEmail,
        userId: request.validatedBody.userId,
        userHash: request.validatedBody.userHash,
        // The visitor's browser language (#219): only used to pick the language of the first hand-over message.
        browserLanguageHeader: request.get('accept-language'),
        // Added by the website's rewrite (frontend/vercel.json), not by the widget. Checked in the service.
        visitorCountryCode: request.query.country,
      })
      response.status(201).json(widgetSession)
    },

    async getWidgetSession(request, response) {
      const conversationWithMessages = await getWidgetConversationWithRecentMessages({
        widgetSession: request.widgetSession,
      })
      response.status(200).json(conversationWithMessages)
    },

    async listWidgetMessages(request, response) {
      const page = await listWidgetMessagesAfterSequence({
        widgetSession: request.widgetSession,
        filters: request.validatedQuery,
      })
      response.status(200).json(page)
    },

    async rateWidgetConversation(request, response) {
      const conversation = await rateWidgetConversation({
        widgetSession: request.widgetSession,
        ...request.validatedBody,
        realtimePublisher,
      })
      response.status(200).json({ conversation })
    },

    async postWidgetMessage(request, response) {
      const { message, replayed } = await postVisitorMessageToWidgetConversation({
        widgetSession: request.widgetSession,
        body: request.validatedBody.body,
        clientMessageId: request.validatedBody.clientMessageId,
        realtimePublisher,
      })
      // 200 for a retry that found the message already saved, 201 when it was created now.
      response.status(replayed ? 200 : 201).json({ message })
    },
  }
}
