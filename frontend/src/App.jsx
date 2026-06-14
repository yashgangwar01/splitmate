import React from 'react'
import { BrowserRouter as Router, Routes, Route, Link, Navigate, Outlet, useParams, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { groupApi, authApi } from './utils/api'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import GroupExpenses from './pages/GroupExpenses'
import GroupBalances from './pages/GroupBalances'
import GroupImport from './pages/GroupImport'
import GroupMembers from './pages/GroupMembers'
import ErrorBoundary from './components/ErrorBoundary'

// Auth Guard Route
function RequireAuth() {
  const token = localStorage.getItem('access_token')
  if (!token) {
    return <Navigate to="/login" replace />
  }
  return <Outlet />
}

// App Layout Wrapper
function AppLayout() {
  const navigate = useNavigate()
  const { id } = useParams()

  // Fetch groups to determine default group and populate dropdown switching
  const { data: groups } = useQuery({
    queryKey: ['groups'],
    queryFn: groupApi.getGroups,
    enabled: !!localStorage.getItem('access_token'),
  })

  // Fetch current user details
  const { data: currentUser } = useQuery({
    queryKey: ['currentUser'],
    queryFn: authApi.getCurrentUser,
    enabled: !!localStorage.getItem('access_token'),
  })

  const activeGroupId = id || groups?.[0]?.id

  return (
    <div className="flex flex-col min-h-screen bg-gray-50/50">
      {/* Sticky Header Navbar */}
      <header className="sticky top-0 z-50 backdrop-blur-md bg-white/80 border-b border-gray-100 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center space-x-6">
            <Link
              to="/dashboard"
              className="text-xl font-bold bg-gradient-to-r from-brand-600 to-emerald-500 bg-clip-text text-transparent flex items-center space-x-2"
            >
              <span>SplitMate</span>
            </Link>

            {activeGroupId && (
              <nav className="hidden md:flex items-center space-x-1">
                <Link
                  to={`/groups/${activeGroupId}/expenses`}
                  className="px-3.5 py-2 text-xs font-bold text-gray-500 hover:text-brand-600 hover:bg-gray-50 rounded-xl transition-all"
                >
                  Expenses
                </Link>
                <Link
                  to={`/groups/${activeGroupId}/balances`}
                  className="px-3.5 py-2 text-xs font-bold text-gray-500 hover:text-brand-600 hover:bg-gray-50 rounded-xl transition-all"
                >
                  Balances
                </Link>
                <Link
                  to={`/groups/${activeGroupId}/members`}
                  className="px-3.5 py-2 text-xs font-bold text-gray-500 hover:text-brand-600 hover:bg-gray-50 rounded-xl transition-all"
                >
                  Members
                </Link>
                <Link
                  to={`/groups/${activeGroupId}/import`}
                  className="px-3.5 py-2 text-xs font-bold text-gray-500 hover:text-brand-600 hover:bg-gray-50 rounded-xl transition-all"
                >
                  Import CSV
                </Link>
              </nav>
            )}
          </div>

          <div className="flex items-center space-x-4">
            {currentUser && (
              <div className="flex items-center space-x-3">
                <div className="text-right">
                  <p className="text-xs font-bold text-gray-800 capitalize leading-none">
                    {currentUser.name || currentUser.username}
                  </p>
                  <p className="text-[10px] text-gray-400 font-semibold mt-0.5">
                    Logged In
                  </p>
                </div>
                <button
                  onClick={() => authApi.logout()}
                  className="px-3 py-1.5 bg-gray-50 hover:bg-red-50 hover:text-red-600 border border-gray-100 rounded-xl text-xxs font-extrabold text-gray-500 transition-all"
                >
                  Sign Out
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Mobile secondary navigation bar */}
        {activeGroupId && (
          <div className="md:hidden border-t border-gray-100 bg-white/90 flex justify-around py-2.5 text-[10px] font-bold text-gray-500">
            <Link to={`/groups/${activeGroupId}/expenses`} className="hover:text-brand-600">
              Expenses
            </Link>
            <Link to={`/groups/${activeGroupId}/balances`} className="hover:text-brand-600">
              Balances
            </Link>
            <Link to={`/groups/${activeGroupId}/members`} className="hover:text-brand-600">
              Members
            </Link>
            <Link to={`/groups/${activeGroupId}/import`} className="hover:text-brand-600">
              Import
            </Link>
          </div>
        )}
      </header>

      {/* Page Content Body */}
      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </main>

      {/* Footer */}
      <footer className="border-t border-gray-100 bg-gray-50/50 py-6 text-center text-xs text-gray-400">
        &copy; {new Date().getFullYear()} SplitMate. Production scaffold setup.
      </footer>
    </div>
  )
}

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/login" element={<Login />} />
        
        {/* Guarded App Routes */}
        <Route element={<RequireAuth />}>
          <Route element={<AppLayout />}>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/groups/:id/expenses" element={<GroupExpenses />} />
            <Route path="/groups/:id/balances" element={<GroupBalances />} />
            <Route path="/groups/:id/import" element={<GroupImport />} />
            <Route path="/groups/:id/members" element={<GroupMembers />} />
          </Route>
        </Route>

        {/* Fallback redirect */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  )
}

export default App
