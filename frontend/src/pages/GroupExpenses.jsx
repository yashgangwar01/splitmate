import React, { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { expenseApi } from '../utils/api'
import { formatCurrency, formatDate } from '../utils/format'
import { TableSkeleton } from '../components/Skeletons'

function GroupExpenses() {
  const { id } = useParams()
  const [selectedExpense, setSelectedExpense] = useState(null)
  
  // Filter States
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [paidBy, setPaidBy] = useState('')
  const [splitType, setSplitType] = useState('')

  // 1. Fetch expenses
  const { data: expenses, isLoading } = useQuery({
    queryKey: ['expenses', id],
    queryFn: () => expenseApi.getExpenses({ group: id })
  })

  // Derive list of unique payers for filter dropdown
  const uniquePayers = expenses
    ? Array.from(new Set(expenses.map(e => e.paid_by_detail?.username))).filter(Boolean)
    : []

  // Apply frontend filtering
  const filteredExpenses = expenses?.filter(exp => {
    // Date filter
    if (startDate && exp.date < startDate) return false
    if (endDate && exp.date > endDate) return false
    
    // Paid by filter
    if (paidBy && exp.paid_by_detail?.username !== paidBy) return false
    
    // Split type filter
    if (splitType && exp.split_type !== splitType) return false
    
    return true
  }) || []

  const handleRowClick = (expense) => {
    setSelectedExpense(expense)
  }

  const handleCloseDrawer = () => {
    setSelectedExpense(null)
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 relative min-h-[80vh]">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight">Expenses</h1>
        <p className="text-sm text-gray-400 font-semibold mt-1">Track and manage group expenditure splits</p>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-3xl border border-gray-100 p-5 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">Start Date</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">End Date</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">Paid By</label>
          <select
            value={paidBy}
            onChange={(e) => setPaidBy(e.target.value)}
            className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm capitalize"
          >
            <option value="">All Payers</option>
            {uniquePayers.map(payer => (
              <option key={payer} value={payer}>{payer}</option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">Split Type</label>
          <select
            value={splitType}
            onChange={(e) => setSplitType(e.target.value)}
            className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
          >
            <option value="">All Splits</option>
            <option value="equal">Equal</option>
            <option value="exact">Exact</option>
            <option value="percentage">Percentage</option>
            <option value="shares">Shares</option>
          </select>
        </div>
      </div>

      {/* Main Expenses Table */}
      {isLoading ? (
        <TableSkeleton cols={5} rows={6} />
      ) : filteredExpenses.length === 0 ? (
        <div className="text-center bg-white rounded-3xl border border-gray-100 py-16 text-gray-400 font-semibold text-sm">
          No expenses match the selected filters.
        </div>
      ) : (
        <div className="bg-white border border-gray-100 rounded-3xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100 text-xs font-bold text-gray-400 uppercase tracking-wider">
                  <th className="py-4 px-6">Title</th>
                  <th className="py-4 px-6">Date</th>
                  <th className="py-4 px-6">Paid By</th>
                  <th className="py-4 px-6">Split Method</th>
                  <th className="py-4 px-6 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredExpenses.map((exp) => (
                  <tr
                    key={exp.id}
                    onClick={() => handleRowClick(exp)}
                    className="hover:bg-gray-50/50 cursor-pointer transition-colors"
                  >
                    <td className="py-4 px-6 font-bold text-gray-800">{exp.title}</td>
                    <td className="py-4 px-6 text-sm text-gray-500 font-medium">{formatDate(exp.date)}</td>
                    <td className="py-4 px-6 text-sm text-gray-600 font-bold capitalize">
                      {exp.paid_by_detail?.name || exp.paid_by_detail?.username}
                    </td>
                    <td className="py-4 px-6">
                      <span className={`inline-flex px-2.5 py-1 text-xs font-bold rounded-lg ${
                        exp.split_type === 'equal' ? 'bg-blue-50 text-blue-700' :
                        exp.split_type === 'exact' ? 'bg-purple-50 text-purple-700' :
                        exp.split_type === 'percentage' ? 'bg-orange-50 text-orange-700' :
                        'bg-pink-50 text-pink-700'
                      }`}>
                        {exp.split_type}
                      </span>
                    </td>
                    <td className="py-4 px-6 text-right font-extrabold text-gray-900">
                      <div>{formatCurrency(exp.total_amount, exp.currency)}</div>
                      {exp.currency === 'USD' && (
                        <div className="text-xs text-gray-400 font-medium mt-0.5">
                          ({formatCurrency(exp.amount_inr, 'INR')})
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Expense Detail Drawer */}
      {selectedExpense && (
        <>
          {/* Backdrop overlay */}
          <div
            onClick={handleCloseDrawer}
            className="fixed inset-0 z-40 bg-gray-900/40 backdrop-blur-sm transition-opacity duration-300"
          />

          {/* Drawer Panel */}
          <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-white shadow-2xl flex flex-col border-l border-gray-100 transform transition-transform duration-300">
            {/* Header */}
            <div className="p-6 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="text-xl font-bold text-gray-900">Expense Details</h3>
                <p className="text-xs text-gray-400 font-medium mt-0.5">ID: {selectedExpense.id}</p>
              </div>
              <button
                onClick={handleCloseDrawer}
                className="w-10 h-10 rounded-full hover:bg-gray-100 flex items-center justify-center text-gray-400 hover:text-gray-700 transition-colors"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Content Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="bg-gray-50 rounded-2xl p-5 border border-gray-100 space-y-3">
                <div className="text-center py-2">
                  <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Total Amount</p>
                  <p className="text-3xl font-black text-gray-900 mt-1">
                    {formatCurrency(selectedExpense.total_amount, selectedExpense.currency)}
                  </p>
                  {selectedExpense.currency === 'USD' && (
                    <p className="text-xs text-gray-400 font-semibold mt-1">
                      Exchange Rate: {selectedExpense.exchange_rate} &bull; ({formatCurrency(selectedExpense.amount_inr, 'INR')})
                    </p>
                  )}
                </div>

                <div className="border-t border-gray-200/60 pt-3 grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block">Payer</span>
                    <span className="font-bold text-gray-800 capitalize">
                      {selectedExpense.paid_by_detail?.name || selectedExpense.paid_by_detail?.username}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block">Date</span>
                    <span className="font-bold text-gray-800">{formatDate(selectedExpense.date)}</span>
                  </div>
                </div>
              </div>

              {/* Title & Notes */}
              <div className="space-y-4">
                <div className="space-y-1">
                  <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block">Title</span>
                  <p className="text-base font-bold text-gray-900 leading-relaxed">{selectedExpense.title}</p>
                </div>
                {selectedExpense.notes && (
                  <div className="space-y-1">
                    <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block">Notes</span>
                    <p className="text-sm text-gray-500 bg-gray-50 p-3 rounded-xl border border-gray-100 whitespace-pre-line leading-relaxed">
                      {selectedExpense.notes}
                    </p>
                  </div>
                )}
              </div>

              {/* Split Breakdown */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block">Splits Breakdown</span>
                  <span className="text-xs font-bold text-brand-600 capitalize bg-brand-50 px-2 py-0.5 rounded-md">
                    {selectedExpense.split_type}
                  </span>
                </div>
                <div className="border border-gray-100 rounded-2xl overflow-hidden bg-white">
                  <div className="divide-y divide-gray-100">
                    {selectedExpense.splits?.map((split) => (
                      <div key={split.id} className="p-4 flex items-center justify-between hover:bg-gray-50/20">
                        <div className="space-y-0.5">
                          <p className="text-sm font-bold text-gray-800 capitalize">
                            {split.user_detail?.name || split.user_detail?.username}
                          </p>
                          {(split.percentage || split.shares) && (
                            <p className="text-xs text-gray-400 font-semibold">
                              {split.percentage ? `${split.percentage}%` : `${split.shares} share(s)`}
                            </p>
                          )}
                        </div>
                        <span className="text-sm font-extrabold text-gray-900">
                          {formatCurrency(split.amount, selectedExpense.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

export default GroupExpenses
