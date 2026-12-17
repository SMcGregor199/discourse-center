import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  loadProjects,
  createProject,
  saveProject,
  normalizeProjectTitle,
  clearProjectState,
  type Project,
  type CitationStyle,
} from '../lib/storage'
import { resetTutorialPrompt } from '../lib/tutorial'
import { CitationStyleSelector } from './CitationStyleSelector'

export function Dashboard() {
  const [projects, setProjects] = useState<Project[]>(() => loadProjects())
  const navigate = useNavigate()
  const [showCitationSelector, setShowCitationSelector] = useState(false)
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null)
  const [draftTitle, setDraftTitle] = useState('')

  const createNewProject = () => {
    setShowCitationSelector(true)
  }

  const handleCitationStyleSelect = (citationStyle: CitationStyle) => {
    const newProject = createProject(undefined, citationStyle)
    saveProject(newProject)
    setProjects(prev => [newProject, ...prev])
    setShowCitationSelector(false)
    navigate(`/projects/${newProject.id}`)
  }

  const handleCitationSelectorCancel = () => {
    setShowCitationSelector(false)
  }

  const openProject = (projectId: string) => {
    if (editingProjectId === projectId) {
      return
    }
    navigate(`/projects/${projectId}`)
  }

  const startRenamingProject = (project: Project) => {
    setEditingProjectId(project.id)
    setDraftTitle(project.title)
  }

  const cancelRenamingProject = () => {
    setEditingProjectId(null)
    setDraftTitle('')
  }

  const saveProjectTitle = (projectId: string) => {
    const normalizedTitle = normalizeProjectTitle(draftTitle)

    setProjects(previousProjects =>
      previousProjects.map(project => {
        if (project.id !== projectId) {
          return project
        }

        const updatedProject = {
          ...project,
          title: normalizedTitle,
          updatedAt: new Date().toISOString(),
        }
        saveProject(updatedProject)
        return updatedProject
      }),
    )

    setEditingProjectId(null)
    setDraftTitle('')
  }

  const openImageRepository = () => {
    navigate('/images')
  }

  const openCitationsLibrary = () => {
    navigate('/citations')
  }

  const resetProjectState = () => {
    if (projects.length > 0 && !window.confirm('Clear all projects and start fresh?')) {
      return
    }

    clearProjectState()
    resetTutorialPrompt()
    setProjects([])
    setEditingProjectId(null)
    setDraftTitle('')
    setShowCitationSelector(false)
    navigate('/')
  }

  const formatDate = (dateString: string) => {
    const date = new Date(dateString)
    const now = new Date()
    const diffTime = Math.abs(now.getTime() - date.getTime())
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24))
    const diffMonths = Math.floor(diffDays / 30)
    
    if (diffMonths > 0) {
      return `${diffMonths} mo`
    } else if (diffDays > 0) {
      return `${diffDays} d`
    } else {
      return 'Today'
    }
  }

  const formatWordCount = (count: number) => {
    return count.toLocaleString()
  }

  return (
    <div className="dashboard" data-tutorial-target="dashboard">
      <div className="dashboard-header">
        <h1>Your Projects</h1>
        <div className="header-actions">
          <button className="reset-projects-btn" onClick={resetProjectState}>
            <span className="reset-icon">↻</span>
            <span>Reset</span>
          </button>
          <button className="image-repo-btn" onClick={() => navigate("/reader")}>Reader</button>
          <button className="image-repo-btn" onClick={openImageRepository}>
            📷 Images
          </button>
          <button className="citation-repo-btn" onClick={openCitationsLibrary}>
            📚 Citations
          </button>
          <button className="new-project-btn" onClick={createNewProject} data-tutorial-target="new-project">
            <span className="plus-icon">+</span>
            <span>New</span>
          </button>
        </div>
      </div>
      
      <div className="projects-grid">
        {projects.map(project => (
          <div 
            key={project.id} 
            className="project-card"
            onClick={() => openProject(project.id)}
            data-tutorial-target="project-card"
          >
            <div className="project-card-header">
              {editingProjectId === project.id ? (
                <form
                  className="project-title-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    saveProjectTitle(project.id)
                  }}
                  onClick={(event) => event.stopPropagation()}
                >
                  <input
                    className="project-title-input"
                    aria-label="Project title"
                    value={draftTitle}
                    onChange={(event) => setDraftTitle(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault()
                        cancelRenamingProject()
                      }
                    }}
                    autoFocus
                  />
                  <div className="project-title-actions">
                    <button type="submit" className="project-title-save">
                      Save
                    </button>
                    <button type="button" className="project-title-cancel" onClick={cancelRenamingProject}>
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <h3 className="project-title">{project.title}</h3>
                  <button
                    type="button"
                    className="project-title-edit"
                    aria-label={`Rename ${project.title}`}
                    onClick={(event) => {
                      event.stopPropagation()
                      startRenamingProject(project)
                    }}
                  >
                    Rename
                  </button>
                </>
              )}
            </div>
            <div className="project-meta">
              <span className="word-count">{formatWordCount(project.wordCount)} words</span>
              <span className="project-age">{formatDate(project.updatedAt)}</span>
            </div>
          </div>
        ))}
      </div>

      {projects.length === 0 && (
        <div className="empty-state">
          <h2>No projects yet</h2>
          <p>Create your first project to get started</p>
        </div>
      )}

      {showCitationSelector && (
        <CitationStyleSelector
          onSelect={handleCitationStyleSelect}
          onCancel={handleCitationSelectorCancel}
        />
      )}
    </div>
  )
}
