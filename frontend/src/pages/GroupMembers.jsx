import React, { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { groupApi } from '../utils/api'
import { formatDate } from '../utils/format'
import { TableSkeleton } from '../components/Skeletons'

// Hardcoded seeded users list to select from (since there is no user listing endpoint)
const SEEDED_USERS = [
  { id: 1, username: 'aisha', name: 'Aisha' },
  { id: 2, username: 'rohan', name: 'Rohan' },
  { id: 3, username: 'priya', name: 'Priya' },
  { id: 4, username: 'meera', name: 'Meera' },
  { id: 5, username: 'sam', name: 'Sam' },
  { id: 6, username: 'dev', name: 'Dev' },
]

function GroupMembers() {
  const { id } = useParams()
  const queryClient = useQueryClient()
  const [selectedUserId, setSelectedUserId] = useState('')
  const [error, setError] = useState('')

  // 1. Fetch group details (which now contains 'memberships' history)
  const { data: groupDetails, isLoading, refetch } = useQuery({
    queryKey: ['groupDetails', id],
    queryFn: () => groupApi.getGroupDetails(id),
  })

  // 2. Add Member Mutation
  const addMemberMutation = useMutation({
    mutationFn: groupApi.addMember,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['groupDetails', id] })
      setSelectedUserId('')
      setError('')
      refetch()
    },
    onError: (err) => {
      setError(err.response?.data?.message || err.response?.data?.error || 'Failed to add member.')
    },
  })

  // 3. Remove Member Mutation
  const removeMemberMutation = useMutation({
    mutationFn: groupApi.removeMember,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['groupDetails', id] })
      refetch()
    },
    onError: (err) => {
      setError(err.response?.data?.error || 'Failed to remove member.')
    },
  })

  const handleAddMemberSubmit = (e) => {
    e.preventDefault()
    setError('')
    if (!selectedUserId) {
      setError('Please select a user to add.')
      return
    }
    addMemberMutation.mutate({ groupId: id, userId: parseInt(selectedUserId) })
  }

  const handleRemoveMember = (userId) => {
    if (window.confirm('Are you sure you want to remove this member? Their past history will be preserved, but they will not participate in new expenses.')) {
      setError('')
      removeMemberMutation.mutate({ groupId: id, userId })
    }
  }

  // Determine who is currently active to filter them out of the addition dropdown
  const activeUserIds = groupDetails?.memberships
    ?.filter((m) => m.left_at === null)
    ?.map((m) => m.user) || []

  const addableUsers = SEEDED_USERS.filter((user) => !activeUserIds.includes(user.id))

  return (
    <div className="space-y-6 max-w-5xl mx-auto px-4 relative min-h-[80vh]">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight">Group Members</h1>
        <p className="text-sm text-gray-400 font-semibold mt-1">
          Group: <span className="text-brand-600 font-bold">{groupDetails?.name}</span>
        </p>
      </div>

      {error && (
        <div className="p-4 bg-red-50 text-red-600 text-xs font-semibold rounded-xl border border-red-100">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Members List Table */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-white border border-gray-100 rounded-3xl overflow-hidden shadow-sm">
            {isLoading ? (
              <TableSkeleton cols={4} rows={5} />
            ) : !groupDetails?.memberships || groupDetails.memberships.length === 0 ? (
              <div className="text-center py-12 text-gray-400 font-semibold">
                No members found in this group.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-100 text-xs font-bold text-gray-400 uppercase tracking-wider">
                      <th className="py-4 px-6">User</th>
                      <th className="py-4 px-6">Joined Date</th>
                      <th className="py-4 px-6">Departure Date</th>
                      <th className="py-4 px-6 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {groupDetails.memberships.map((membership) => {
                      const user = membership.user_detail
                      const nameDisplay = user?.name || user?.username
                      const isActive = membership.left_at === null
                      const isCreator = groupDetails.created_by === user?.id

                      return (
                        <tr key={membership.id} className="hover:bg-gray-50/20">
                          <td className="py-4 px-6">
                            <div className="flex items-center space-x-2.5">
                              <div className="w-8 h-8 rounded-full bg-brand-50 text-brand-700 font-bold flex items-center justify-center capitalize text-xs">
                                {user?.username?.[0]}
                              </div>
                              <div>
                                <p className="font-bold text-gray-800 capitalize leading-snug">
                                  {nameDisplay}
                                </p>
                                <p className="text-xxs text-gray-400 font-semibold">
                                  {user?.email}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-4 px-6 text-gray-500 font-medium">
                            {formatDate(membership.joined_at)}
                          </td>
                          <td className="py-4 px-6">
                            {isActive ? (
                              <span className="inline-flex px-2 py-0.5 rounded-md text-xxs font-extrabold bg-emerald-50 text-emerald-700">
                                Active
                              </span>
                            ) : (
                              <span className="inline-flex px-2 py-0.5 rounded-md text-xxs font-extrabold bg-gray-100 text-gray-500">
                                Left {formatDate(membership.left_at)}
                              </span>
                            )}
                          </td>
                          <td className="py-4 px-6 text-right">
                            {isCreator ? (
                              <span className="text-xxs font-bold text-brand-600 bg-brand-50 px-2 py-0.5 rounded-md">
                                Creator
                              </span>
                            ) : isActive ? (
                              <button
                                onClick={() => handleRemoveMember(user?.id)}
                                disabled={removeMemberMutation.isPending}
                                className="text-xs font-bold text-red-500 hover:text-red-700 disabled:text-gray-300 transition-colors"
                              >
                                Remove
                              </button>
                            ) : (
                              <span className="text-xxs text-gray-400 font-semibold italic">Inactive</span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Add Member Column */}
        <div className="lg:col-span-1">
          <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
            <h3 className="text-lg font-bold text-gray-800">Add Member</h3>
            <p className="text-xs text-gray-400 font-semibold leading-relaxed">
              Add active users to start splitting expenses and tracking balances with them.
            </p>

            <form onSubmit={handleAddMemberSubmit} className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block">
                  Select User
                </label>
                <select
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
                  required
                >
                  <option value="">Choose User...</option>
                  {addableUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.username})
                    </option>
                  ))}
                </select>
              </div>

              {addableUsers.length === 0 ? (
                <p className="text-xxs text-gray-400 font-bold italic">
                  All seeded users are currently active members of this group.
                </p>
              ) : (
                <button
                  type="submit"
                  disabled={addMemberMutation.isPending}
                  className="w-full py-2.5 bg-brand-600 hover:bg-brand-700 disabled:bg-gray-300 text-white font-bold rounded-xl transition-all shadow-sm flex items-center justify-center text-sm"
                >
                  {addMemberMutation.isPending ? 'Adding...' : 'Add to Group'}
                </button>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}

export default GroupMembers
