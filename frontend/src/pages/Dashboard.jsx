import React from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { groupApi, balanceApi, expenseApi, authApi } from '../utils/api'
import { formatCurrency, formatDate } from '../utils/format'
import { CardSkeleton, ListSkeleton } from '../components/Skeletons'

function Dashboard() {
  // 1. Get current user
  const { data: currentUser, isLoading: isUserLoading } = useQuery({
    queryKey: ['currentUser'],
    queryFn: authApi.getCurrentUser
  })

  // 2. Get groups
  const { data: groups, isLoading: isGroupsLoading } = useQuery({
    queryKey: ['groups'],
    queryFn: groupApi.getGroups
  })

  const activeGroup = groups?.[0]

  // 3. Get balances
  const { data: balanceData, isLoading: isBalancesLoading } = useQuery({
    queryKey: ['balances', activeGroup?.id],
    queryFn: () => balanceApi.getBalances({ groupId: activeGroup?.id }),
    enabled: !!activeGroup?.id
  })

  // 4. Get recent expenses
  const { data: expenses, isLoading: isExpensesLoading } = useQuery({
    queryKey: ['expenses', activeGroup?.id],
    queryFn: () => expenseApi.getExpenses({ group: activeGroup?.id }),
    enabled: !!activeGroup?.id
  })

  const recentExpenses = expenses?.slice(0, 5) || []

  if (isUserLoading || isGroupsLoading) {
    return (
      <div className="space-y-6 max-w-5xl mx-auto px-4">
        <div className="h-10 bg-gray-200 rounded w-1/4 animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <CardSkeleton /><CardSkeleton /><CardSkeleton />
        </div>
        <div className="space-y-3">
          <div className="h-6 bg-gray-200 rounded w-1/6 animate-pulse" />
          <ListSkeleton />
        </div>
      </div>
    )
  }

  if (!groups || groups.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] text-center max-w-md mx-auto px-4">
        <h3 className="text-xl font-bold text-gray-900 mb-2">No Groups Found</h3>
        <p className="text-sm text-gray-500 mb-6">
          You are not currently a member of any shared expense groups. Please contact your administrator.
        </p>
      </div>
    )
  }

  // Calculate my balance
  const myUsername = currentUser?.username
  const myBalance = balanceData?.raw_balances?.[myUsername] || 0

  return (
    <div className="space-y-8 max-w-5xl mx-auto px-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight">
            Hi, {currentUser?.name || currentUser?.username}!
          </h1>
          <p className="text-sm text-gray-400 font-semibold mt-1">
            Active Group: <span className="text-brand-600 font-bold">{activeGroup?.name}</span>
          </p>
        </div>
        <div className="flex items-center space-x-3">
          <Link
            to={`/groups/${activeGroup?.id}/expenses`}
            className="px-4 py-2.5 bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold rounded-xl transition-all shadow-sm"
          >
            View Expenses
          </Link>
          <Link
            to={`/groups/${activeGroup?.id}/import`}
            className="px-4 py-2.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-sm font-semibold rounded-xl transition-all"
          >
            Import CSV
          </Link>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* User Balance Card */}
        <div className="bg-white rounded-3xl border border-gray-100 p-6 shadow-md hover:shadow-lg transition-shadow duration-300">
          <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">My Net Balance</h3>
          {isBalancesLoading ? (
            <div className="h-8 bg-gray-100 rounded w-1/2 animate-pulse mt-2" />
          ) : (
            <div>
              <p className={`text-3xl font-black ${myBalance > 0 ? 'text-emerald-600' : myBalance < 0 ? 'text-red-600' : 'text-gray-900'}`}>
                {formatCurrency(myBalance)}
              </p>
              <p className="text-xs text-gray-400 font-medium mt-1">
                {myBalance > 0 ? 'Owed to you overall' : myBalance < 0 ? 'You owe overall' : 'Settled up'}
              </p>
            </div>
          )}
        </div>

        {/* Simplified debts view summary */}
        <div className="bg-white rounded-3xl border border-gray-100 p-6 shadow-md hover:shadow-lg transition-shadow duration-300 md:col-span-2">
          <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Group Balance Summary</h3>
          {isBalancesLoading ? (
            <div className="space-y-2">
              <div className="h-4 bg-gray-100 rounded w-3/4 animate-pulse" />
              <div className="h-4 bg-gray-100 rounded w-1/2 animate-pulse" />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-36 overflow-y-auto pr-2">
              {Object.entries(balanceData?.raw_balances || {}).map(([uname, bal]) => {
                if (uname === myUsername) return null
                return (
                  <div key={uname} className="flex items-center justify-between p-2.5 bg-gray-50 rounded-xl border border-gray-100">
                    <span className="text-sm font-bold text-gray-700 capitalize">{uname}</span>
                    <span className={`text-sm font-black ${bal > 0 ? 'text-emerald-600' : bal < 0 ? 'text-red-600' : 'text-gray-400'}`}>
                      {bal > 0 ? 'Owed ' : bal < 0 ? 'Owes ' : ''}{formatCurrency(Math.abs(bal))}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Activity List */}
      <div className="bg-white rounded-3xl border border-gray-100 p-6 shadow-md">
        <div className="flex items-center justify-between mb-6">
          <h3 className="text-lg font-bold text-gray-900">Recent Group Expenses</h3>
          <Link to={`/groups/${activeGroup?.id}/expenses`} className="text-sm font-bold text-brand-600 hover:text-brand-700 transition-colors">
            View All
          </Link>
        </div>

        {isExpensesLoading ? (
          <ListSkeleton />
        ) : recentExpenses.length === 0 ? (
          <div className="text-center py-8 text-gray-400 font-medium text-sm">
            No expenses logged yet. Create one on the expenses page!
          </div>
        ) : (
          <div className="divide-y divide-gray-50">
            {recentExpenses.map((exp) => (
              <div key={exp.id} className="py-4 flex items-center justify-between hover:bg-gray-50/50 rounded-xl px-2 transition-colors">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-gray-800">{exp.title}</p>
                  <p className="text-xs text-gray-400 font-semibold">
                    Paid by <span className="capitalize text-gray-600">{exp.paid_by_detail?.username}</span> &bull; {formatDate(exp.date)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-extrabold text-gray-900">
                    {formatCurrency(exp.total_amount, exp.currency)}
                  </p>
                  {exp.currency === 'USD' && (
                    <p className="text-xs text-gray-400 font-medium">
                      ({formatCurrency(exp.amount_inr, 'INR')})
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default Dashboard
