import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeftRight, Bell, Globe, Menu, MessageSquare, X } from 'lucide-react'
import { useAuth } from '../context/AuthContext.jsx'
import { useLanguage } from '../context/LanguageContext.jsx'
import { api } from '../lib/api.js'

export default function BuyerHeader({ active }) {
  const { user, unreadNotifications, setUnreadNotifications, logout, switchMode } = useAuth()
  const { lang, setLang, t, languages } = useLanguage()
  const [menuOpen, setMenuOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [switchingMode, setSwitchingMode] = useState(false)
  const [notifs, setNotifs] = useState([])
  const navigate = useNavigate()

  const cls = (name) => (active === name ? 'active' : undefined)

  useEffect(() => {
    if (!notifOpen || !user) return
    api('/api/notifications')
      .then((d) => {
        setNotifs(d.items || [])
        setUnreadNotifications(d.unread || 0)
      })
      .catch(() => {})
  }, [notifOpen, user, setUnreadNotifications])

  const handleLogout = async () => {
    await logout()
    setMenuOpen(false)
    navigate('/')
  }

  const handleSwitchMode = async () => {
    if (!user || user.role === 'admin' || switchingMode) return
    setSwitchingMode(true)
    try {
      const updated = await switchMode('seller')
      setMenuOpen(false)
      navigate(updated.role === 'client' ? '/client-dashboard' : '/dashboard')
    } finally {
      setSwitchingMode(false)
    }
  }

  const markAllRead = async () => {
    await api('/api/notifications/read-all', { method: 'PUT' }).catch(() => {})
    setNotifs((ns) => ns.map((n) => ({ ...n, is_read: 1 })))
    setUnreadNotifications(0)
  }

  return (
    <header className="sk-header">
      <div className="sk-header-inner">
        <Link className="sk-brand" to="/" aria-label="Skillrora home">
          <span className="sk-brand-mark">S</span>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ lineHeight: 1.1 }}>Skillrora</span>
            <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--sk-primary)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>{t('brandTag')}</span>
          </div>
        </Link>

        {/* Desktop Nav */}
        <nav className="sk-nav" aria-label="Buyer navigation">
          <Link className={cls('home')} to="/">{t('home')}</Link>
          <Link className={cls('explore')} to="/explore">{t('exploreFreelancers')}</Link>
          <Link className={cls('gigs')} to="/projects">{t('browseGigs')}</Link>
          <Link className={cls('post')} to="/create-project">{t('postProject')}</Link>
          <Link className={cls('projects')} to="/client-dashboard">{t('myProjects')}</Link>
          <Link className={cls('orders')} to="/orders">{t('myOrders')}</Link>
          <Link className={cls('messages')} to="/messages"><MessageSquare size={18} /></Link>
          <Link className={cls('notifications')} to="/notifications"><Bell size={18} />{unreadNotifications > 0 && <span className="sk-badge-dot">{unreadNotifications}</span>}</Link>
          <Link className={cls('profile')} to="/my-profile">{t('profile')}</Link>
          <button className="sk-btn sk-btn-outline sk-btn-sm sk-desktop-only" onClick={handleSwitchMode} disabled={switchingMode}>
            <ArrowLeftRight size={13} />{switchingMode ? 'Switching...' : 'Switch to Seller'}</button>
          <button className="sk-btn sk-btn-outline sk-btn-sm sk-desktop-only" onClick={handleLogout}>{t('logout')}</button>
        </nav>

        {/* Actions & Mobile toggle */}
        <div className="sk-header-actions">
          {/* Language selector */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Globe size={16} color="var(--sk-muted)" />
            <select className="sk-lang-select" value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Select Language">
              {languages.map((l) => (
                <option key={l.code} value={l.code}>{l.native} ({l.name})</option>
              ))}
            </select>
          </div>

          {/* Mobile toggle */}
          <button type="button" className="sk-mobile-toggle" aria-label={menuOpen ? 'Close menu' : 'Open menu'} onClick={() => setMenuOpen((o) => !o)}>
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      <div className={`sk-mobile-drawer ${menuOpen ? 'open' : ''}`}>
        <Link to="/" onClick={() => setMenuOpen(false)}>{t('home')}</Link>
        <Link to="/explore" onClick={() => setMenuOpen(false)}>{t('exploreFreelancers')}</Link>
        <Link to="/projects" onClick={() => setMenuOpen(false)}>{t('browseGigs')}</Link>
        <Link to="/create-project" onClick={() => setMenuOpen(false)}>{t('postProject')}</Link>
        <Link to="/client-dashboard" onClick={() => setMenuOpen(false)}>{t('myProjects')}</Link>
        <Link to="/orders" onClick={() => setMenuOpen(false)}>{t('myOrders')}</Link>
        <Link to="/messages" onClick={() => setMenuOpen(false)}>{t('messages')}</Link>
        <Link to="/notifications" onClick={() => setMenuOpen(false)}>{t('notifications')} {unreadNotifications > 0 && `(${unreadNotifications})`}</Link>
        <Link to="/my-profile" onClick={() => setMenuOpen(false)}>{t('profile')}</Link>
        <button onClick={handleSwitchMode} disabled={switchingMode}>{switchingMode ? 'Switching...' : 'Switch to Seller'}</button>
        <button onClick={handleLogout}>{t('logout')}</button>
      </div>
    </header>
  )
}
