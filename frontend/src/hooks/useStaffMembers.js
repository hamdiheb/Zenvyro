import { useEffect, useMemo, useState } from 'react'
import { listStaffUsers } from '../api/usersApi.js'

// The business's staff, loaded once. nameFor(userId) turns an id from an event or assignment into a name.
export function useStaffMembers() {
  const [staffMembers, setStaffMembers] = useState([])

  useEffect(() => {
    let isCancelled = false
    listStaffUsers()
      .then((usersResponse) => {
        if (!isCancelled) {
          setStaffMembers(usersResponse.users)
        }
      })
      .catch(() => {})
    return () => {
      isCancelled = true
    }
  }, [])

  const nameById = useMemo(() => new Map(staffMembers.map((staffMember) => [staffMember.id, staffMember.name])), [staffMembers])
  return { staffMembers, nameFor: (userId) => nameById.get(userId) || '' }
}
