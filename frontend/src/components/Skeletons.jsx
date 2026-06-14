import React from 'react'

export function CardSkeleton() {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6 animate-pulse space-y-4">
      <div className="h-4 w-1/3 bg-gray-100/85 rounded" />
      <div className="h-8 w-2/3 bg-gray-200/85 rounded" />
      <div className="h-3 w-1/2 bg-gray-100/85 rounded" />
    </div>
  )
}

export function ListSkeleton({ count = 5 }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="bg-white rounded-2xl border border-gray-100 p-4 flex items-center justify-between animate-pulse">
          <div className="space-y-2 w-1/3">
            <div className="h-4 bg-gray-200/85 rounded w-3/4" />
            <div className="h-3 bg-gray-100/85 rounded w-1/2" />
          </div>
          <div className="h-6 bg-gray-200/85 rounded w-16" />
        </div>
      ))}
    </div>
  )
}

export function TableSkeleton({ rows = 5, cols = 4 }) {
  return (
    <div className="border border-gray-100 rounded-2xl bg-white overflow-hidden animate-pulse">
      <div className="bg-gray-50 h-12 flex items-center px-6 border-b border-gray-100">
        {Array.from({ length: cols }).map((_, idx) => (
          <div key={idx} className="h-4 bg-gray-200/85 rounded w-20 mr-12" />
        ))}
      </div>
      <div className="divide-y divide-gray-100">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div key={rIdx} className="h-14 flex items-center px-6">
            {Array.from({ length: cols }).map((_, cIdx) => (
              <div key={cIdx} className="h-3 bg-gray-100/85 rounded w-24 mr-12" />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
