# Project Charter: AI Connect

## 1. Project Purpose and Objectives
AI Connect is a browser based social media platform for people interested in artificial intelligence. It brings users together through technical posts, articles, problem discussions and communities. Recommendations help users discover relevant content and other people with similar interests, while AI tools support image/video inference and post editing.

## 2. Stakeholders & Roles
* **Product Owner:** Alperen Kara
* **Software Engineering Team:**
    * Kerem Kayabaş : Backend / Project Manager
    * Ali Mert Kaya : Backend / Information Coordinator
    * Oğuzhan Gündoğdu : Frontend / Quality & Test Coordinator
    * Alperen Kara : Frontend / Product Manager
    * Sami Kaan Tamer : Backend / Documentation
    * Antigravity
* **GH Repo/Project URL:** https://github.com/KrmKayabasi/AIConnect.git

## 3. Project Scope
### Project Domain
The project combines technology, AI education, social interaction, and entertainment, with an emphasis on technical content and practical knowledge sharing. Key users are the people that posts frequently and are passionate about technology and artificial intelligence.

### In-Scope
* Accounts and access control: Registration, sign in, sign out, basic profiles, and backend authorization that restricts content modification to an authorized role
* Feed and social interaction: Creating, viewing, editing, and deleting posts, following users, a chronological feed, likes and comments
* Articles: Publishing and reading longer technical articles, organized with topics and tags
* Issues: Community discussions of technical AI questions and problems, with replies and proposed solutions
* Communities: Requesting, joining, leaving communities and sharing content within them. Platform administrators review, archive and delete communities; each community has its own community admins who manage its members and posts.
* Search and recommendations: Keyword search across community content, recommendations of relevant content and users
* AI assisted posting: Image/video inference by model APIs, post editing and creating with users reviewing suggestions before posting
* Notification: real-time notifications about followed users and communities. Also their posts, articles and issues.

### Out-of-Scope

* Direct messaging
* Stories and live broadcasting
* Native applications
* Monetization and payments
* Model development and training
* Advanced media editing
* Autonomous AI publishing
* Moderation of user content by platform administrators (community admins moderate only inside their own community)

## 4. Technology Stack

### Backend Stack
* Python and FastAPI
* PostgreSQL
* SQLAlchemy and Alembic
* Elasticsearch
* Apache Kafka
* Redis
* MinIO
* Docker
* JWT
* Git/Github

### Frontend Stack
* React
* Vite
* Bootstrap

### AI Stack
* Image and video inference
* Editing revisions of posts, subject to user review 
* Antigravity

## 5. Project Milestones
| Deliverable                       | Deadline          |
|---                                |---                |
| Project Charter                   | 05.10.2026 23:59  |
| Project Plan                      | 19.10.2026 23:59  |
| Requirement Specification Report  | 02.11.2026 23:59  |
| Requirement Analysis Report       | 23.11.2026 23:59  |
| Software Design Report            | 07.12.2026 23:59  |
| Software Test Report              | 21.12.2026 23:59  |
| Codebase                          | 25.12.2026 23:59  |
| Demo                              | 26.12.2026 23:59  |
| Presentation                      | 28.12.2026 23:59  |

