import request from 'supertest'

export const FIRST_VISITOR_MESSAGE = 'Hello, is anyone there?'

export function postVisitorMessage(app, { sessionToken, ...payload }) {
  return request(app).post('/api/widget/messages').set('Authorization', `Bearer ${sessionToken}`).send(payload)
}

// Opens the chat and writes the first message, which creates the conversation (#167).
// country: the code the website's rewrite adds in production.
export async function startVisitorConversation(app, { widgetKey, name, email, country, body = FIRST_VISITOR_MESSAGE }) {
  const startResponse = await request(app)
    .post('/api/widget/sessions')
    .query(country === undefined ? {} : { country })
    .send({ widgetKey, name, email })
  if (startResponse.status !== 201) {
    throw new Error(`Starting the chat answered ${startResponse.status}.`)
  }
  const { sessionToken } = startResponse.body
  const messageResponse = await postVisitorMessage(app, { sessionToken, body })
  if (messageResponse.status !== 201) {
    throw new Error(`The first message answered ${messageResponse.status}.`)
  }
  const { message } = messageResponse.body
  return { sessionToken, message, conversation: { id: message.conversationId } }
}
