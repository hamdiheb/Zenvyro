import { requestJson } from './apiClient.js'

const USERS_BASE_PATH = '/api/users'

// { users: [{ id, name, email, role }] }. Open to every staff role (the agent picker and activity names).
export function listStaffUsers() {
  return requestJson(USERS_BASE_PATH)
}
