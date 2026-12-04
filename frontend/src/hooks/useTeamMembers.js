import { useCallback, useEffect, useState } from 'react'
import { listStaffUsers, removeUser, updateUserRole } from '../api/usersApi.js'

// The staff list for the Team page, with role changes and removal. Changes are applied to the list
// once the server confirms them.
export function useTeamMembers() {
  const [teamState, setTeamState] = useState({ members: [], isLoading: true, errorMessage: '' })

  const loadMembers = useCallback(async () => {
    try {
      const usersResponse = await listStaffUsers()
      setTeamState({ members: usersResponse.users, isLoading: false, errorMessage: '' })
    } catch (error) {
      setTeamState({ members: [], isLoading: false, errorMessage: error.message })
    }
  }, [])

  useEffect(() => {
    const firstLoadId = setTimeout(loadMembers, 0)
    return () => clearTimeout(firstLoadId)
  }, [loadMembers])

  const changeRole = async (userId, role) => {
    await updateUserRole(userId, role)
    setTeamState((current) => ({
      ...current,
      members: current.members.map((member) => (member.id === userId ? { ...member, role } : member)),
    }))
  }

  const removeMember = async (userId) => {
    await removeUser(userId)
    setTeamState((current) => ({ ...current, members: current.members.filter((member) => member.id !== userId) }))
  }

  return { ...teamState, reloadMembers: loadMembers, changeRole, removeMember }
}
