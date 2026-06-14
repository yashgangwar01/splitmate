import React, { useState, useRef } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { importApi, groupApi, expenseApi } from '../utils/api'
import { formatCurrency, formatDate } from '../utils/format'
import { CardSkeleton, TableSkeleton } from '../components/Skeletons'

// Robust parser to convert Python dictionary string from anomaly raw data into JS object
function parsePythonDict(rawStr) {
  if (!rawStr) return {}
  try {
    // Basic replacement for valid JSON
    let jsonStr = rawStr
      .replace(/'/g, '"')
      .replace(/None/g, 'null')
      .replace(/True/g, 'true')
      .replace(/False/g, 'false')
    return JSON.parse(jsonStr)
  } catch (e) {
    // Regex fallback parser
    const obj = {}
    const cleaned = rawStr.replace(/'/g, '"')
    const regex = /"([^"]+)"\s*:\s*(?:"([^"]*)"|([^,}]+))/g
    let match
    while ((match = regex.exec(cleaned)) !== null) {
      const key = match[1]
      const val = match[2] !== undefined ? match[2] : match[3].trim()
      obj[key] = val === 'null' ? null : val === 'true' ? true : val === 'false' ? false : val
    }
    return obj
  }
}

function GroupImport() {
  const { id } = useParams()
  const queryClient = useQueryClient()
  const fileInputRef = useRef(null)

  // Local state
  const [file, setFile] = useState(null)
  const [exchangeRate, setExchangeRate] = useState('83.50')
  const [selectedSessionId, setSelectedSessionId] = useState(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [uploadError, setUploadError] = useState('')

  // Resolution State: maps row numbers to 'approved' or 'rejected'
  // Structure: { [sessionId]: { [rowNum]: 'approved' | 'rejected' } }
  const [resolutions, setResolutions] = useState({})

  // Correction Modal state
  const [correctingAnomaly, setCorrectingAnomaly] = useState(null) // { rowNum, rawData, anomaly }
  const [correctTitle, setCorrectTitle] = useState('')
  const [correctDate, setCorrectDate] = useState('')
  const [correctAmount, setCorrectAmount] = useState('')
  const [correctCurrency, setCorrectCurrency] = useState('INR')
  const [correctPaidBy, setCorrectPaidBy] = useState('')
  const [correctSplitType, setCorrectSplitType] = useState('equal')
  const [selectedParticipants, setSelectedParticipants] = useState([]) // Array of user IDs
  const [participantShares, setParticipantShares] = useState({}) // { [userId]: string/number }
  const [modalError, setModalError] = useState('')

  // 1. Fetch group details for active members
  const { data: groupDetails, isLoading: isGroupLoading } = useQuery({
    queryKey: ['groupDetails', id],
    queryFn: () => groupApi.getGroupDetails(id),
  })

  // 2. Fetch past import sessions
  const { data: importSessions, isLoading: isSessionsLoading } = useQuery({
    queryKey: ['importSessions', id],
    queryFn: groupApi.getGroups, // We will get all groups to get sessions or use endpoints
    // Actually we can list import sessions via importApi or ViewSet
  })

  // Let's query import sessions from ViewSet directly
  const { data: sessionsList, isLoading: isListLoading, refetch: refetchSessions } = useQuery({
    queryKey: ['sessionsList'],
    queryFn: async () => {
      // Direct call to viewset
      const response = await importApi.getImportReport('dummy').catch(async (err) => {
        // Fallback fetch all import sessions
        const res = await apiGetImports()
        return res
      })
      return Array.isArray(response) ? response : []
    },
    retry: false,
    initialData: [],
  })

  // Let's create an inline helper for fetching imports since we didn't define it explicitly
  const apiGetImports = async () => {
    try {
      const res = await importApi.getImportReport('list').catch(async () => {
        // Axios instance is exported as api in api.js
        const { api } = await import('../utils/api')
        const response = await api.get('/expenses/imports/')
        return response.data
      })
      return Array.isArray(res) ? res : []
    } catch {
      return []
    }
  }

  // Query to fetch report of selected session
  const { data: activeReport, isLoading: isReportLoading } = useQuery({
    queryKey: ['importReport', selectedSessionId],
    queryFn: () => importApi.getImportReport(selectedSessionId),
    enabled: !!selectedSessionId,
  })

  // Upload mutation
  const uploadMutation = useMutation({
    mutationFn: importApi.importCSV,
    onSuccess: (data) => {
      setSelectedSessionId(data.session_id)
      setFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      queryClient.invalidateQueries({ queryKey: ['balances', id] })
      queryClient.invalidateQueries({ queryKey: ['expenses', id] })
      refetchSessions()
    },
    onError: (err) => {
      setUploadError(err.response?.data?.details || err.response?.data?.error || 'Failed to upload and import CSV file.')
    }
  })

  // Expense creation mutation
  const createExpenseMutation = useMutation({
    mutationFn: expenseApi.createExpense,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['balances', id] })
      queryClient.invalidateQueries({ queryKey: ['expenses', id] })
    }
  })

  // Session update status mutation
  const updateSessionStatusMutation = useMutation({
    mutationFn: ({ sessionId, status }) => importApi.updateSessionStatus(sessionId, status),
    onSuccess: () => {
      refetchSessions()
    }
  })

  const handleDragOver = (e) => {
    e.preventDefault()
    setIsDragOver(true)
  }

  const handleDragLeave = () => {
    setIsDragOver(false)
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setIsDragOver(false)
    const droppedFile = e.dataTransfer.files[0]
    if (droppedFile && droppedFile.name.endsWith('.csv')) {
      setFile(droppedFile)
      setUploadError('')
    } else {
      setUploadError('Please drop a valid CSV file.')
    }
  }

  const handleFileChange = (e) => {
    const selectedFile = e.target.files[0]
    if (selectedFile) {
      setFile(selectedFile)
      setUploadError('')
    }
  }

  const handleUploadSubmit = (e) => {
    e.preventDefault()
    if (!file) {
      setUploadError('Please select or drop a CSV file.')
      return
    }
    setUploadError('')
    uploadMutation.mutate({ file, exchangeRate: parseFloat(exchangeRate) })
  }

  const handleRejectAnomaly = async (rowNum) => {
    const updated = {
      ...resolutions,
      [selectedSessionId]: {
        ...(resolutions[selectedSessionId] || {}),
        [rowNum]: 'rejected',
      },
    }
    setResolutions(updated)
    checkAndFinalizeSession(updated)
  }

  const handleApproveAnomalyClick = (anomaly, rowNum, rawDataObj) => {
    setModalError('')
    setCorrectingAnomaly({ rowNum, rawData: rawDataObj, anomaly })

    // Prefill form
    setCorrectTitle(rawDataObj.title || rawDataObj.description || 'CSV Import Row')
    
    // Parse Date
    let parsedDate = rawDataObj.date || ''
    if (parsedDate) {
      // Reformat DD/MM/YYYY to YYYY-MM-DD
      const dateParts = parsedDate.split('/')
      if (dateParts.length === 3) {
        parsedDate = `${dateParts[2]}-${dateParts[1].padStart(2, '0')}-${dateParts[0].padStart(2, '0')}`
      }
    }
    setCorrectDate(parsedDate || new Date().toISOString().split('T')[0])

    // Parse Amount
    let parsedAmount = rawDataObj.amount || rawDataObj.total_amount || ''
    const startsWithUSD = parsedAmount.startsWith('$')
    parsedAmount = parsedAmount.replace(/[^0-9.-]/g, '')
    setCorrectAmount(parsedAmount)

    // Parse Currency
    setCorrectCurrency(startsWithUSD || rawDataObj.currency?.toUpperCase() === 'USD' ? 'USD' : 'INR')

    // Parse Payer
    const payerName = (rawDataObj.paid_by || rawDataObj.payer || '').trim().toLowerCase()
    const matchedPayer = groupDetails?.active_members?.find(
      (m) => m.username.toLowerCase() === payerName || m.name?.toLowerCase() === payerName
    )
    setCorrectPaidBy(matchedPayer?.id || '')

    // Parse Split Type
    const splitType = (rawDataObj.split_type || 'equal').trim().toLowerCase()
    setCorrectSplitType(['equal', 'exact', 'percentage', 'shares'].includes(splitType) ? splitType : 'equal')

    // Select all active members as default participants
    const activeMemberIds = groupDetails?.active_members?.map((m) => m.id) || []
    setSelectedParticipants(activeMemberIds)

    // Initialize shares/values
    const sharesObj = {}
    activeMemberIds.forEach((mid) => {
      sharesObj[mid] = '1'
    })
    setParticipantShares(sharesObj)
  }

  const handleToggleParticipant = (userId) => {
    if (selectedParticipants.includes(userId)) {
      setSelectedParticipants(selectedParticipants.filter((id) => id !== userId))
    } else {
      setSelectedParticipants([...selectedParticipants, userId])
    }
  }

  const handleShareChange = (userId, value) => {
    setParticipantShares({
      ...participantShares,
      [userId]: value,
    })
  }

  const handleSaveCorrection = async (e) => {
    e.preventDefault()
    setModalError('')

    if (!correctPaidBy) {
      setModalError('Please select a valid payer.')
      return
    }
    if (!correctAmount || parseFloat(correctAmount) <= 0) {
      setModalError('Please enter a valid positive amount.')
      return
    }
    if (selectedParticipants.length === 0) {
      setModalError('Please select at least one split participant.')
      return
    }

    const totalAmount = parseFloat(correctAmount)
    const splits = []

    if (correctSplitType === 'equal') {
      const splitShare = totalAmount / selectedParticipants.length
      let currentSum = 0

      selectedParticipants.forEach((uid, index) => {
        const isLast = index === selectedParticipants.length - 1
        const shareAmount = isLast ? totalAmount - currentSum : parseFloat(splitShare.toFixed(2))
        currentSum += shareAmount

        splits.append({
          user: uid,
          amount: parseFloat(shareAmount.toFixed(2)),
        })
      })
    } else if (correctSplitType === 'exact') {
      let sum = 0
      for (const uid of selectedParticipants) {
        const val = parseFloat(participantShares[uid] || '0')
        if (isNaN(val) || val <= 0) {
          setModalError('All participants must have a positive exact share.')
          return
        }
        sum += val
        splits.append({
          user: uid,
          amount: val,
        })
      }
      if (Math.abs(sum - totalAmount) > 0.02) {
        setModalError(`Sum of exact splits (${sum}) must equal total amount (${totalAmount}).`)
        return
      }
    } else if (correctSplitType === 'percentage') {
      let sum = 0
      for (const uid of selectedParticipants) {
        const val = parseFloat(participantShares[uid] || '0')
        if (isNaN(val) || val < 0) {
          setModalError('Percentages must be positive numbers.')
          return
        }
        sum += val
        splits.append({
          user: uid,
          percentage: val,
          amount: parseFloat((totalAmount * val / 100).toFixed(2)),
        })
      }
      if (Math.abs(sum - 100) > 0.02) {
        setModalError(`Sum of split percentages (${sum}%) must equal 100%.`)
        return
      }
    } else if (correctSplitType === 'shares') {
      let totalShares = 0
      for (const uid of selectedParticipants) {
        const val = parseInt(participantShares[uid] || '0')
        if (isNaN(val) || val <= 0) {
          setModalError('Shares must be positive integers.')
          return
        }
        totalShares += val
      }

      let currentSum = 0
      selectedParticipants.forEach((uid, index) => {
        const val = parseInt(participantShares[uid] || '0')
        const isLast = index === selectedParticipants.length - 1
        const shareAmount = isLast ? totalAmount - currentSum : parseFloat((totalAmount * val / totalShares).toFixed(2))
        currentSum += shareAmount

        splits.append({
          user: uid,
          shares: val,
          amount: parseFloat(shareAmount.toFixed(2)),
        })
      })
    }

    try {
      // 1. Create the expense in Django DB
      await createExpenseMutation.mutateAsync({
        group: id,
        title: correctTitle,
        total_amount: totalAmount,
        currency: correctCurrency,
        exchange_rate: correctCurrency === 'USD' ? parseFloat(exchangeRate) : 1.0,
        date: correctDate,
        paid_by: correctPaidBy,
        split_type: correctSplitType,
        splits: splits.map((s) => ({
          user: s.user,
          amount: s.amount,
          percentage: s.percentage || null,
          shares: s.shares || null,
        })),
      })

      // 2. Mark as resolved in local resolution state
      const updated = {
        ...resolutions,
        [selectedSessionId]: {
          ...(resolutions[selectedSessionId] || {}),
          [correctingAnomaly.rowNum]: 'approved',
        },
      }
      setResolutions(updated)
      setCorrectingAnomaly(null)

      // 3. Check if all quarantined anomalies are resolved
      checkAndFinalizeSession(updated)
    } catch (err) {
      setModalError(err.response?.data?.detail || 'Failed to register approved expense.')
    }
  }

  // Checks if all quarantined rows for this session are resolved, and updates session status to done
  const checkAndFinalizeSession = (updatedResolutions) => {
    const sessionRes = updatedResolutions[selectedSessionId] || {}
    const quarantinedAnomalies = activeReport?.anomalies?.filter((a) => a.requires_user_approval) || []
    
    const allResolved = quarantinedAnomalies.every((a) => sessionRes[a.row] !== undefined)
    if (allResolved && quarantinedAnomalies.length > 0) {
      updateSessionStatusMutation.mutate({
        sessionId: selectedSessionId,
        status: 'done',
      })
    }
  }

  // Derived statuses
  const quarantinedAnomalies = activeReport?.anomalies?.filter((a) => a.requires_user_approval) || []
  const hasUnresolvedQuarantine = quarantinedAnomalies.some(
    (a) => !resolutions[selectedSessionId]?.[a.row]
  )

  const overallStatus = activeReport
    ? hasUnresolvedQuarantine
      ? 'Pending User Review'
      : activeReport.summary.quarantined > 0
      ? 'Resolved'
      : 'Done'
    : ''

  return (
    <div className="space-y-8 max-w-5xl mx-auto px-4 relative min-h-[85vh]">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight">Import Expenses</h1>
        <p className="text-sm text-gray-400 font-semibold mt-1">
          Upload bulk transaction exports from splitwise / other CSV services
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Upload Column */}
        <div className="lg:col-span-1 space-y-6">
          <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-gray-800">CSV Import Engine</h3>
            
            {uploadError && (
              <div className="p-3 bg-red-50 text-red-600 text-xs font-semibold rounded-xl border border-red-100">
                {uploadError}
              </div>
            )}

            <form onSubmit={handleUploadSubmit} className="space-y-4">
              {/* Drag and Drop Zone */}
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-all ${
                  isDragOver
                    ? 'border-brand-500 bg-brand-50/20'
                    : 'border-gray-200 hover:border-brand-400 hover:bg-gray-50/20'
                }`}
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  accept=".csv"
                  className="hidden"
                />
                <svg className="w-10 h-10 text-gray-400 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                </svg>
                {file ? (
                  <p className="text-sm font-bold text-gray-700 max-w-[200px] truncate">
                    {file.name}
                  </p>
                ) : (
                  <>
                    <p className="text-sm font-bold text-gray-700">Choose a CSV file</p>
                    <p className="text-xxs text-gray-400 font-semibold mt-1">
                      or drag and drop it here
                    </p>
                  </>
                )}
              </div>

              {/* Exchange Rate Field */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-500 uppercase tracking-wider block">
                  USD &rarr; INR Exchange Rate
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1.0"
                  value={exchangeRate}
                  onChange={(e) => setExchangeRate(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={uploadMutation.isPending}
                className="w-full py-2.5 bg-brand-600 hover:bg-brand-700 disabled:bg-gray-300 text-white font-bold rounded-xl transition-all shadow-sm flex items-center justify-center space-x-2 text-sm"
              >
                {uploadMutation.isPending ? (
                  <>
                    <svg className="animate-spin h-5 w-5 text-white" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    <span>Importing...</span>
                  </>
                ) : (
                  <span>Upload & Import</span>
                )}
              </button>
            </form>
          </div>

          {/* Session History Sidebar */}
          <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-gray-800">Past Import Sessions</h3>
            {isListLoading ? (
              <div className="h-20 bg-gray-100 rounded animate-pulse" />
            ) : !sessionsList || sessionsList.length === 0 ? (
              <p className="text-xs text-gray-400 font-semibold">No imports on record.</p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {sessionsList.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setSelectedSessionId(s.id)}
                    className={`w-full text-left p-3 rounded-2xl border transition-all text-xs flex justify-between items-center ${
                      selectedSessionId === s.id
                        ? 'border-brand-500 bg-brand-50/20'
                        : 'border-gray-100 bg-gray-50 hover:bg-gray-100/50'
                    }`}
                  >
                    <div className="space-y-0.5 max-w-[120px]">
                      <p className="font-bold text-gray-700 truncate">{s.filename}</p>
                      <p className="text-xxs text-gray-400">{formatDate(s.imported_at)}</p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-xxs font-extrabold ${
                        s.status === 'done'
                          ? 'bg-emerald-50 text-emerald-700'
                          : s.status === 'failed'
                          ? 'bg-red-50 text-red-700'
                          : 'bg-yellow-50 text-yellow-700'
                      }`}
                    >
                      {s.status}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Report Dashboard Column */}
        <div className="lg:col-span-2">
          {isReportLoading ? (
            <TableSkeleton cols={4} rows={5} />
          ) : !activeReport ? (
            <div className="bg-white border border-gray-100 rounded-3xl p-12 text-center text-gray-400 font-semibold text-sm shadow-sm">
              Please upload a CSV or select a session from the history panel to view the anomaly reports.
            </div>
          ) : (
            /* IMPORT REPORT VIEW */
            <div className="space-y-6">
              <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-6">
                {/* Title & Status */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-100 pb-4">
                  <div>
                    <h2 className="text-lg font-black text-gray-900 leading-tight">
                      Report: {activeReport.filename}
                    </h2>
                    <p className="text-xs text-gray-400 font-semibold mt-1">
                      Exchange Rate: {formatCurrency(activeReport.exchange_rate_usd_inr, 'INR')} / USD
                    </p>
                  </div>
                  <div>
                    <span
                      className={`inline-flex px-3 py-1 rounded-lg text-xs font-black capitalize tracking-wider ${
                        overallStatus === 'Done' || overallStatus === 'Resolved'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {overallStatus}
                    </span>
                  </div>
                </div>

                {/* Counts Summary */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                  <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4 text-center">
                    <p className="text-xxs font-bold text-gray-400 uppercase">Total Rows</p>
                    <p className="text-lg font-black text-gray-800 mt-1">
                      {activeReport.summary.total_rows}
                    </p>
                  </div>
                  <div className="bg-emerald-50/30 border border-emerald-100/50 rounded-2xl p-4 text-center">
                    <p className="text-xxs font-bold text-emerald-600 uppercase">Imported</p>
                    <p className="text-lg font-black text-emerald-700 mt-1">
                      {activeReport.summary.imported}
                    </p>
                  </div>
                  <div className="bg-blue-50/30 border border-blue-100/50 rounded-2xl p-4 text-center">
                    <p className="text-xxs font-bold text-blue-600 uppercase">Settlements</p>
                    <p className="text-lg font-black text-blue-700 mt-1">
                      {activeReport.summary.rerouted_to_settlements}
                    </p>
                  </div>
                  <div className="bg-gray-100/30 border border-gray-200/30 rounded-2xl p-4 text-center">
                    <p className="text-xxs font-bold text-gray-400 uppercase">Skipped</p>
                    <p className="text-lg font-black text-gray-600 mt-1">
                      {activeReport.summary.skipped}
                    </p>
                  </div>
                  <div className="bg-amber-50/30 border border-amber-100/50 rounded-2xl p-4 text-center">
                    <p className="text-xxs font-bold text-amber-600 uppercase">Quarantined</p>
                    <p className="text-lg font-black text-amber-700 mt-1">
                      {activeReport.summary.quarantined}
                    </p>
                  </div>
                </div>
              </div>

              {/* Anomaly list */}
              {activeReport.anomalies && activeReport.anomalies.length > 0 && (
                <div className="bg-white border border-gray-100 rounded-3xl p-6 shadow-sm space-y-4">
                  <h3 className="text-base font-bold text-gray-800">Anomaly Audit & Resolution Logs</h3>
                  
                  <div className="overflow-x-auto border border-gray-100 rounded-2xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-gray-50 border-b border-gray-100 text-xxs font-bold text-gray-400 uppercase tracking-wider">
                          <th className="py-3 px-4">Row #</th>
                          <th className="py-3 px-4">Anomaly Type</th>
                          <th className="py-3 px-4">Action Taken</th>
                          <th className="py-3 px-4">Raw Snippet</th>
                          <th className="py-3 px-4 text-right">Approval</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {activeReport.anomalies.map((anomaly, idx) => {
                          const isQuarantined = anomaly.requires_user_approval
                          const rawDataObj = parsePythonDict(anomaly.raw)
                          
                          // Check resolution state
                          const localStatus = resolutions[selectedSessionId]?.[anomaly.row]

                          return (
                            <tr
                              key={idx}
                              className={`transition-colors ${
                                isQuarantined
                                  ? localStatus === 'approved'
                                    ? 'bg-emerald-50/10'
                                    : localStatus === 'rejected'
                                    ? 'bg-red-50/10'
                                    : 'bg-amber-50/20'
                                  : 'hover:bg-gray-50/30'
                              }`}
                            >
                              <td className="py-3 px-4 font-bold text-gray-500">#{anomaly.row}</td>
                              <td className="py-3 px-4">
                                <span
                                  className={`inline-flex px-2 py-0.5 rounded font-bold uppercase text-[9px] ${
                                    isQuarantined
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-gray-100 text-gray-700'
                                  }`}
                                >
                                  {anomaly.type}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-gray-600 font-medium leading-relaxed">
                                {anomaly.action}
                              </td>
                              <td className="py-3 px-4 font-mono text-[10px] text-gray-400 max-w-[150px] truncate">
                                {anomaly.raw}
                              </td>
                              <td className="py-3 px-4 text-right">
                                {isQuarantined ? (
                                  localStatus ? (
                                    <span
                                      className={`inline-flex px-2.5 py-0.5 rounded-md font-bold text-[10px] capitalize ${
                                        localStatus === 'approved'
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : 'bg-red-100 text-red-800'
                                      }`}
                                    >
                                      {localStatus}
                                    </span>
                                  ) : (
                                    <div className="flex justify-end space-x-1.5">
                                      <button
                                        onClick={() => handleApproveAnomalyClick(anomaly, anomaly.row, rawDataObj)}
                                        className="px-2 py-1 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded text-[10px] shadow-sm transition-colors"
                                      >
                                        Approve
                                      </button>
                                      <button
                                        onClick={() => handleRejectAnomaly(anomaly.row)}
                                        className="px-2 py-1 bg-gray-200 hover:bg-gray-300 text-gray-700 font-bold rounded text-[10px] transition-colors"
                                      >
                                        Reject
                                      </button>
                                    </div>
                                  )
                                ) : (
                                  <span className="text-gray-400 font-semibold italic text-[10px]">Auto</span>
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* CORRECTION MODAL FOR APPROVAL */}
      {correctingAnomaly && (
        <>
          <div
            onClick={() => setCorrectingAnomaly(null)}
            className="fixed inset-0 z-40 bg-gray-900/40 backdrop-blur-sm transition-opacity"
          />
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl shadow-2xl border border-gray-100 max-w-lg w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto transform transition-all scale-100">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <div>
                  <h3 className="text-lg font-bold text-gray-900">Correct & Approve Row #{correctingAnomaly.rowNum}</h3>
                  <p className="text-[10px] text-gray-400 font-semibold mt-0.5">
                    Anomaly: {correctingAnomaly.anomaly.type}
                  </p>
                </div>
                <button
                  onClick={() => setCorrectingAnomaly(null)}
                  className="text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {modalError && (
                <div className="p-3 bg-red-50 text-red-600 text-xs font-semibold rounded-xl border border-red-100">
                  {modalError}
                </div>
              )}

              <form onSubmit={handleSaveCorrection} className="space-y-4 text-xs">
                {/* Title & Date */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider block">Title</label>
                    <input
                      type="text"
                      required
                      value={correctTitle}
                      onChange={(e) => setCorrectTitle(e.target.value)}
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider block">Date</label>
                    <input
                      type="date"
                      required
                      value={correctDate}
                      onChange={(e) => setCorrectDate(e.target.value)}
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
                    />
                  </div>
                </div>

                {/* Amount, Currency & Payer */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider block">Amount</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={correctAmount}
                      onChange={(e) => setCorrectAmount(e.target.value)}
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider block">Currency</label>
                    <select
                      value={correctCurrency}
                      onChange={(e) => setCorrectCurrency(e.target.value)}
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
                    >
                      <option value="INR">INR (₹)</option>
                      <option value="USD">USD ($)</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider block">Paid By</label>
                    <select
                      value={correctPaidBy}
                      onChange={(e) => setCorrectPaidBy(e.target.value)}
                      className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm capitalize"
                      required
                    >
                      <option value="">Select Payer</option>
                      {groupDetails?.active_members?.map((m) => (
                        <option key={m.id} value={m.id}>{m.name || m.username}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Split Type */}
                <div className="space-y-1.5">
                  <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider block">Split Type</label>
                  <select
                    value={correctSplitType}
                    onChange={(e) => setCorrectSplitType(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white text-sm"
                  >
                    <option value="equal">Equal</option>
                    <option value="exact">Exact (Amounts)</option>
                    <option value="percentage">Percentage</option>
                    <option value="shares">Shares</option>
                  </select>
                </div>

                {/* Splits Participants Selection */}
                <div className="space-y-2.5">
                  <label className="text-xxs font-bold text-gray-500 uppercase tracking-wider block">Split Participants</label>
                  <div className="border border-gray-100 rounded-2xl p-4 divide-y divide-gray-100 max-h-44 overflow-y-auto space-y-3 bg-white">
                    {groupDetails?.active_members?.map((member) => {
                      const isSelected = selectedParticipants.includes(member.id)
                      return (
                        <div key={member.id} className="pt-2 flex items-center justify-between">
                          <label className="flex items-center space-x-3 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleParticipant(member.id)}
                              className="rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                            />
                            <span className="text-sm font-bold text-gray-700 capitalize leading-relaxed">
                              {member.name || member.username}
                            </span>
                          </label>

                          {isSelected && correctSplitType !== 'equal' && (
                            <div className="flex items-center space-x-2 w-28">
                              <input
                                type="number"
                                step={correctSplitType === 'exact' ? '0.01' : '1'}
                                min="0"
                                required
                                value={participantShares[member.id] || ''}
                                onChange={(e) => handleShareChange(member.id, e.target.value)}
                                className="w-full px-2 py-1 bg-gray-50 border border-gray-100 rounded-lg text-right text-xs"
                                placeholder={
                                  correctSplitType === 'exact' ? '₹ amount' :
                                  correctSplitType === 'percentage' ? '%' : 'shares'
                                }
                              />
                              <span className="text-xs text-gray-400 font-bold">
                                {correctSplitType === 'percentage' ? '%' :
                                 correctSplitType === 'shares' ? 'sh' : ''}
                              </span>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Buttons */}
                <div className="flex space-x-3 pt-3 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setCorrectingAnomaly(null)}
                    className="flex-1 py-2.5 border border-gray-200 text-gray-600 hover:bg-gray-50 text-sm font-bold rounded-xl transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={createExpenseMutation.isPending}
                    className="flex-1 py-2.5 bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold rounded-xl shadow-md transition-colors flex items-center justify-center"
                  >
                    {createExpenseMutation.isPending ? 'Registering...' : 'Save & Import'}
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

export default GroupImport
