import React, { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { balanceApi, groupApi, settlementApi } from '../utils/api'
import { formatCurrency, formatDate } from '../utils/format'
import { CardSkeleton, TableSkeleton } from '../components/Skeletons'

function GroupBalances() {
  const { id } = useParams()
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState('summary') // 'summary' or 'settle'
  const [asOfDate, setAsOfDate] = useState('')
  const [selectedUserLedger, setSelectedUserLedger] = useState(null) // { username, id } or null
  const [activeSettlement, setActiveSettlement] = useState(null) // { from, to, amount } or null
  const [settlementAmount, setSettlementAmount] = useState('')
  const [settlementDate, setSettlementDate] = useState(new Date().toISOString().split('T')[0])
  const [settlementNotes, setSettlementNotes] = useState('')
  const [settlementCurrency, setSettlementCurrency] = useState('INR')

  // 1. Fetch group details to map usernames to IDs
  const { data: groupDetails, isLoading: isGroupLoading } = useQuery({
    queryKey: ['groupDetails', id],
    queryFn: () => groupApi.getGroupDetails(id),
  })

  // 2. Fetch balances summary
  const { data: balances, isLoading: isBalancesLoading, refetch: refetchBalances } = useQuery({
    queryKey: ['balances', id, asOfDate],
    queryFn: () => balanceApi.getBalances({ groupId: id, asOfDate: asOfDate || undefined }),
  })

  // 3. Fetch user ledger progression (only when selectedUserLedger is set)
  const { data: userLedger, isLoading: isLedgerLoading } = useQuery({
    queryKey: ['userLedger', id, selectedUserLedger?.id, asOfDate],
    queryFn: () => balanceApi.getUserBreakdown({
      groupId: id,
      userId: selectedUserLedger?.id,
      asOfDate: asOfDate || undefined
    }),
    enabled: !!selectedUserLedger?.id,
  })

  // 4. Create Settlement Mutation
  const settlementMutation = useMutation({
    mutationFn: settlementApi.createSettlement,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['balances', id] })
      queryClient.invalidateQueries({ queryKey: ['expenses', id] })
      setActiveSettlement(null)
      setSettlementAmount('')
      setSettlementNotes('')
    },
  })

  const handleOpenLedger = (username) => {
    const member = groupDetails?.active_members?.find(
      (m) => m.username.toLowerCase() === username.toLowerCase()
    )
    if (member) {
      setSelectedUserLedger({ username, id: member.id })
    }
  }

  const handleOpenSettlement = (debt) => {
    const fromMember = groupDetails?.active_members?.find(
      (m) => m.username.toLowerCase() === debt.from.toLowerCase()
    )
    const toMember = groupDetails?.active_members?.find(
      (m) => m.username.toLowerCase() === debt.to.toLowerCase()
    )

    if (fromMember && toMember) {
      setActiveSettlement({
        from: fromMember,
        to: toMember,
        amount: debt.amount,
      })
      setSettlementAmount(debt.amount.toString())
      setSettlementNotes(`Settled up: ${fromMember.name || fromMember.username} to ${toMember.name || toMember.username}`)
    }
  }

  const handleSubmitSettlement = (e) => {
    e.preventDefault()
    if (!activeSettlement || !settlementAmount) return

    settlementMutation.mutate({
      group: id,
      paid_by: activeSettlement.from.id,
      paid_to: activeSettlement.to.id,
      amount: parseFloat(settlementAmount),
      currency: settlementCurrency,
      date: settlementDate,
      notes: settlementNotes,
    })
  }

  const isPageLoading = isGroupLoading || isBalancesLoading

  return (
    <div className="space-y-6 max-w-5xl mx-auto px-4 relative min-h-[85vh]">
      {/* Header & Date Filter */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight">Balances</h1>
          <p className="text-sm text-gray-400 font-semibold mt-1">
            Group: <span className="text-brand-600 font-bold">{groupDetails?.name}</span>
          </p>
        </div>
        <div className="flex items-center space-x-3 bg-white border border-gray-100 rounded-2xl p-2 shadow-sm">
          <label className="text-xs font-bold text-gray-400 uppercase tracking-wider pl-2">As of date:</label>
          <input
            type="date"
            value={asOfDate}
            onChange={(e) => setAsOfDate(e.target.value)}
            className="px-3 py-1.5 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
          />
          {asOfDate && (
            <button
              onClick={() => setAsOfDate('')}
              className="text-xs text-red-500 hover:text-red-700 font-bold pr-2"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-100 flex space-x-8">
        <button
          onClick={() => setActiveTab('summary')}
          className={`pb-4 text-sm font-bold border-b-2 transition-all ${
            activeTab === 'summary'
              ? 'border-brand-500 text-brand-600'
              : 'border-transparent text-gray-400 hover:text-gray-600'
          }`}
        >
          Summary
        </button>
        <button
          onClick={() => setActiveTab('settle')}
          className={`pb-4 text-sm font-bold border-b-2 transition-all ${
            activeTab === 'settle'
              ? 'border-brand-500 text-brand-600'
              : 'border-transparent text-gray-400 hover:text-gray-600'
          }`}
        >
          Settle Up
        </button>
      </div>

      {/* Content */}
      {isPageLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : activeTab === 'summary' ? (
        /* SUMMARY TAB */
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {Object.entries(balances?.raw_balances || {}).map(([username, balance]) => {
              const member = groupDetails?.active_members?.find(
                (m) => m.username.toLowerCase() === username.toLowerCase()
              )
              const nameDisplay = member?.name || username

              return (
                <div
                  key={username}
                  className="bg-white rounded-3xl border border-gray-100 p-6 shadow-sm hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex items-center space-x-2">
                      <div className="w-8 h-8 rounded-full bg-brand-50 text-brand-700 font-extrabold flex items-center justify-center capitalize text-sm">
                        {username[0]}
                      </div>
                      <h3 className="text-base font-extrabold text-gray-800 capitalize">
                        {nameDisplay}
                      </h3>
                    </div>

                    <div className="pt-2">
                      <p
                        className={`text-2xl font-black ${
                          balance > 0.01
                            ? 'text-emerald-600'
                            : balance < -0.01
                            ? 'text-red-600'
                            : 'text-gray-500'
                        }`}
                      >
                        {balance > 0.01 ? '+' : ''}
                        {formatCurrency(balance)}
                      </p>
                      <p className="text-xs text-gray-400 font-semibold mt-0.5">
                        {balance > 0.01
                          ? 'Owed to this member'
                          : balance < -0.01
                          ? 'Owed by this member'
                          : 'Fully settled up'}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => handleOpenLedger(username)}
                    className="mt-6 w-full py-2 bg-gray-50 hover:bg-brand-50 hover:text-brand-600 border border-gray-100 rounded-xl text-xs font-bold text-gray-500 transition-all"
                  >
                    View Ledger History
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        /* SETTLE UP TAB */
        <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
          <h3 className="text-lg font-bold text-gray-800">Optimized Settle Up Routes</h3>
          <p className="text-xs text-gray-400 font-semibold leading-relaxed">
            SplitMate automatically minimizes transaction routes to settle all group debts with the fewest total payments.
          </p>

          {!balances?.simplified_debts || balances.simplified_debts.length === 0 ? (
            <div className="text-center py-12 bg-gray-50/50 rounded-2xl border border-dashed border-gray-200 text-gray-400 font-semibold text-sm">
              All balances are settled! No payments required.
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {balances.simplified_debts.map((debt, index) => {
                const fromMember = groupDetails?.active_members?.find(
                  (m) => m.username.toLowerCase() === debt.from.toLowerCase()
                )
                const toMember = groupDetails?.active_members?.find(
                  (m) => m.username.toLowerCase() === debt.to.toLowerCase()
                )

                const fromName = fromMember?.name || debt.from
                const toName = toMember?.name || debt.to

                return (
                  <div
                    key={index}
                    className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-center space-x-3">
                      <div className="w-10 h-10 rounded-full bg-orange-50 border border-orange-100 flex items-center justify-center text-orange-600">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
                        </svg>
                      </div>
                      <div>
                        <p className="text-sm font-bold text-gray-800 leading-relaxed">
                          <span className="capitalize">{fromName}</span> pays{' '}
                          <span className="capitalize text-brand-600">{toName}</span>
                        </p>
                        <p className="text-xs text-gray-400 font-semibold">
                          Optimized debt matching
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-4">
                      <span className="text-base font-black text-gray-900">
                        {formatCurrency(debt.amount)}
                      </span>
                      <button
                        onClick={() => handleOpenSettlement(debt)}
                        className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-xl shadow-sm transition-all"
                      >
                        Record Payment
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* USER LEDGER HISTORY DRAWER */}
      {selectedUserLedger && (
        <>
          <div
            onClick={() => setSelectedUserLedger(null)}
            className="fixed inset-0 z-40 bg-gray-900/40 backdrop-blur-sm transition-opacity duration-300"
          />
          <div className="fixed inset-y-0 right-0 z-50 w-full max-w-lg bg-white shadow-2xl flex flex-col border-l border-gray-100 transform transition-transform duration-300">
            <div className="p-6 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="text-xl font-bold text-gray-900 capitalize">
                  {selectedUserLedger.username}'s Ledger
                </h3>
                <p className="text-xs text-gray-400 font-semibold mt-0.5">
                  Traceable expense & settlement progression
                </p>
              </div>
              <button
                onClick={() => setSelectedUserLedger(null)}
                className="w-10 h-10 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400 hover:text-gray-700 transition-colors"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {isLedgerLoading ? (
                <TableSkeleton cols={3} rows={6} />
              ) : !userLedger || userLedger.length === 0 ? (
                <div className="text-center py-16 text-gray-400 font-semibold text-sm">
                  No activity history logged.
                </div>
              ) : (
                <div className="border border-gray-100 rounded-2xl overflow-hidden bg-white shadow-sm">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100 text-xs font-bold text-gray-400 uppercase tracking-wider">
                        <th className="py-3 px-4">Date/Description</th>
                        <th className="py-3 px-4 text-right">Impact</th>
                        <th className="py-3 px-4 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {userLedger.map((tx, idx) => (
                        <tr key={idx} className="hover:bg-gray-50/30">
                          <td className="py-3.5 px-4">
                            <p className="font-bold text-gray-800 leading-tight">{tx.title}</p>
                            <span className="text-xxs font-semibold text-gray-400">
                              {formatDate(tx.date)}
                            </span>
                          </td>
                          <td
                            className={`py-3.5 px-4 text-right font-bold ${
                              tx.your_share > 0.01
                                ? 'text-emerald-600'
                                : tx.your_share < -0.01
                                ? 'text-red-600'
                                : 'text-gray-500'
                            }`}
                          >
                            {tx.your_share > 0.01 ? '+' : ''}
                            {formatCurrency(tx.your_share)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-black text-gray-900">
                            {formatCurrency(tx.cumulative_balance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* RECORD SETTLEMENT MODAL */}
      {activeSettlement && (
        <>
          <div
            onClick={() => setActiveSettlement(null)}
            className="fixed inset-0 z-40 bg-gray-900/40 backdrop-blur-sm transition-opacity"
          />
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl shadow-2xl border border-gray-100 max-w-md w-full p-6 space-y-6 transform transition-all scale-100">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <h3 className="text-lg font-bold text-gray-900">Record Settlement</h3>
                <button
                  onClick={() => setActiveSettlement(null)}
                  className="text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {settlementMutation.isError && (
                <div className="p-3 bg-red-50 text-red-600 text-xs font-semibold rounded-xl border border-red-100">
                  {settlementMutation.error?.response?.data?.detail || 'Failed to record settlement.'}
                </div>
              )}

              <form onSubmit={handleSubmitSettlement} className="space-y-4">
                {/* Transfer Info card */}
                <div className="bg-gray-50 p-4 rounded-2xl border border-gray-100 flex items-center justify-between">
                  <div className="text-center w-1/3">
                    <p className="text-xxs font-bold text-gray-400 uppercase">Debtor</p>
                    <p className="text-sm font-black text-gray-800 capitalize leading-relaxed">
                      {activeSettlement.from.name || activeSettlement.from.username}
                    </p>
                  </div>
                  <div className="text-gray-300">
                    <svg className="w-6 h-6 animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                    </svg>
                  </div>
                  <div className="text-center w-1/3">
                    <p className="text-xxs font-bold text-gray-400 uppercase">Creditor</p>
                    <p className="text-sm font-black text-brand-600 capitalize leading-relaxed">
                      {activeSettlement.to.name || activeSettlement.to.username}
                    </p>
                  </div>
                </div>

                {/* Amount & Currency */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2 space-y-1.5">
                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Amount</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={settlementAmount}
                      onChange={(e) => setSettlementAmount(e.target.value)}
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Currency</label>
                    <select
                      value={settlementCurrency}
                      onChange={(e) => setSettlementCurrency(e.target.value)}
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
                    >
                      <option value="INR">INR (₹)</option>
                      <option value="USD">USD ($)</option>
                    </select>
                  </div>
                </div>

                {/* Date */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Payment Date</label>
                  <input
                    type="date"
                    required
                    value={settlementDate}
                    onChange={(e) => setSettlementDate(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
                  />
                </div>

                {/* Notes */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">Notes</label>
                  <textarea
                    rows={2}
                    value={settlementNotes}
                    onChange={(e) => setSettlementNotes(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
                  />
                </div>

                {/* Buttons */}
                <div className="flex space-x-3 pt-3">
                  <button
                    type="button"
                    onClick={() => setActiveSettlement(null)}
                    className="flex-1 py-2.5 border border-gray-200 text-gray-600 hover:bg-gray-50 text-sm font-bold rounded-xl transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={settlementMutation.isPending}
                    className="flex-1 py-2.5 bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold rounded-xl shadow-md transition-colors flex items-center justify-center space-x-2"
                  >
                    {settlementMutation.isPending ? (
                      <>
                        <svg className="animate-spin h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                        </svg>
                        <span>Recording...</span>
                      </>
                    ) : (
                      <span>Save Payment</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export default GroupBalances
