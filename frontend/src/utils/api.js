import axios from 'axios'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000/api'

export const api = axios.create({
  baseURL: API_URL,
})

// Request interceptor to attach JWT token
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('access_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
}, (error) => {
  return Promise.reject(error)
})

// Response interceptor to handle token refresh automatically
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config
    if (error.response?.status === 401 && !originalRequest._retry && originalRequest.url !== '/users/token/') {
      originalRequest._retry = true
      try {
        const refresh = localStorage.getItem('refresh_token')
        if (refresh) {
          const res = await axios.post(`${API_URL}/users/token/refresh/`, { refresh })
          localStorage.setItem('access_token', res.data.access)
          originalRequest.headers.Authorization = `Bearer ${res.data.access}`
          return api(originalRequest)
        }
      } catch (err) {
        localStorage.removeItem('access_token')
        localStorage.removeItem('refresh_token')
        window.location.href = '/login'
      }
    }
    return Promise.reject(error)
  }
)

// API actions
export const authApi = {
  login: async ({ username, password }) => {
    const res = await api.post('/users/token/', { username, password })
    localStorage.setItem('access_token', res.data.access)
    if (res.data.refresh) {
      localStorage.setItem('refresh_token', res.data.refresh)
    }
    return res.data
  },
  logout: () => {
    localStorage.removeItem('access_token')
    localStorage.removeItem('refresh_token')
    window.location.href = '/login'
  },
  getCurrentUser: async () => {
    const res = await api.get('/users/me/')
    return res.data
  }
}

export const groupApi = {
  getGroups: async () => {
    const res = await api.get('/expenses/groups/')
    return res.data
  },
  getGroupDetails: async (id) => {
    const res = await api.get(`/expenses/groups/${id}/`)
    return res.data
  },
  getGroupMemberships: async (groupId) => {
    // Standard list members via app routing
    const res = await api.get(`/expenses/groups/${groupId}/`)
    return res.data.active_members || []
  },
  addMember: async ({ groupId, userId }) => {
    const res = await api.post(`/expenses/groups/${groupId}/members/`, { user_id: userId })
    return res.data
  },
  removeMember: async ({ groupId, userId }) => {
    const res = await api.delete(`/expenses/groups/${groupId}/members/${userId}/`)
    return res.data
  }
}

export const expenseApi = {
  getExpenses: async ({ group, include_deleted = false, ...params }) => {
    const res = await api.get('/expenses/expenses/', {
      params: { group, include_deleted, ...params }
    })
    return res.data
  },
  createExpense: async (data) => {
    const res = await api.post('/expenses/expenses/', data)
    return res.data
  },
  deleteExpense: async (id) => {
    const res = await api.delete(`/expenses/expenses/${id}/`)
    return res.data
  }
}

export const settlementApi = {
  createSettlement: async (data) => {
    const res = await api.post('/expenses/settlements/', data)
    return res.data
  }
}

export const importApi = {
  importCSV: async ({ file, exchangeRate }) => {
    const formData = new FormData()
    formData.append('file', file)
    formData.append('exchange_rate', exchangeRate)
    const res = await api.post('/import/', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    })
    return res.data
  },
  getImportReport: async (sessionId) => {
    const res = await api.get(`/import/${sessionId}/report/`)
    return res.data
  },
  updateSessionStatus: async (sessionId, status) => {
    const res = await api.patch(`/expenses/imports/${sessionId}/`, { status })
    return res.data
  }
}

export const balanceApi = {
  getBalances: async ({ groupId, asOfDate }) => {
    const res = await api.get(`/groups/${groupId}/balances/`, {
      params: { as_of_date: asOfDate }
    })
    return res.data
  },
  getSimplifiedDebts: async ({ groupId, asOfDate }) => {
    const res = await api.get(`/groups/${groupId}/balances/simplified/`, {
      params: { as_of_date: asOfDate }
    })
    return res.data
  },
  getUserBreakdown: async ({ groupId, userId, asOfDate }) => {
    const res = await api.get(`/groups/${groupId}/balances/user/${userId}/`, {
      params: { as_of_date: asOfDate }
    })
    return res.data
  }
}
