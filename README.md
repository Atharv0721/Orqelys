
<div align="center">

# Orqelys

### Think. Connect. Execute.

**Agentic AI & Autonomous Workflow Automation Platform**

Transforming natural language into intelligent actions,
connected experiences and autonomous digital workflows.

![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=for-the-badge&logo=mongodb&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-1C3C3C?style=for-the-badge)
![Redis](https://img.shields.io/badge/Redis-DC382D?style=for-the-badge&logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)

[![Live Demo](https://img.shields.io/badge/Live_Demo-Orqelys-7C3AED?style=for-the-badge&logo=vercel&logoColor=white)](https://orqelys.vercel.app/)

![Agentic AI](https://img.shields.io/badge/Agentic_AI-7C3AED?style=flat-square)
![MCP](https://img.shields.io/badge/Model_Context_Protocol-000000?style=flat-square)
![RAG](https://img.shields.io/badge/RAG-2563EB?style=flat-square)
![Architecture](https://img.shields.io/badge/Architecture-Microservices-orange?style=flat-square)

</div>

---

## Live Demo

**[Open the Orqelys live demo](https://orqelys.vercel.app/)**

Select **Continue with Google** to sign in and open the workspace. Start with a chat, then explore the AI agents and workflow dashboard.

## Overview

**AI shouldn't just answer. It should reason, remember, connect and execute.**

Orqelys is an Agentic AI and Autonomous Workflow Automation Platform that combines specialized AI agents, persistent memory, external application integrations and intelligent workflow execution within a unified ecosystem.

Unlike conventional AI chatbots, Orqelys bridges the gap between conversational intelligence and real-world actions through tool calling, multi-agent orchestration, retrieval-augmented generation and asynchronous automation.

## What Can Orqelys Do?

- Generate code, conduct research and answer complex questions.
- Analyze documents using retrieval-augmented generation.
- Understand and generate images.
- Generate downloadable PDF documents and PowerPoint presentations.
- Retrieve information from connected applications.
- Schedule emails, calendar events, tasks and Telegram messages.
- Retrieve GitHub repositories and create issues.
- Execute scheduled and recurring workflows.
- Remember user preferences across conversations.
- Monitor automation execution through a centralized dashboard.

## Key Features

| Capability | Description |
|---|---|
| Agentic AI | Specialized agents for conversation, coding, research, vision and document generation. |
| Multi-Agent Orchestration | LangGraph-based routing and coordination of AI workflows. |
| Model Context Protocol | Standardized integration of AI agents with external tools. |
| AI Tool Calling | Natural-language interaction with connected applications. |
| Autonomous Automation | Scheduled and recurring workflows powered by background workers. |
| Persistent AI Memory | Personalized, context-aware interactions across conversations. |
| Retrieval-Augmented Generation | Vector-based semantic retrieval and intelligent PDF analysis. |
| Multimodal AI | Image understanding, image generation and document creation. |
| Multi-LLM Architecture | Multiple AI providers with automatic fallback mechanisms. |
| Human-in-the-Loop | Explicit user approval before sensitive external actions. |
| SaaS Infrastructure | Credit-based billing, payments, authentication and rate limiting. |
| Automation Dashboard | Centralized workflow management and execution monitoring. |

## Connected Applications

| Integration | Capabilities |
|---|---|
| GitHub | Repository discovery, file retrieval and issue creation |
| Gmail | Email retrieval, draft creation and email scheduling |
| Google Drive | File discovery, supported document retrieval and report uploads |
| Google Calendar | Event retrieval, creation and scheduling |
| Google Tasks | Task retrieval, creation and updates |
| Telegram | Automated and scheduled messaging |

External integrations require user authorization and appropriate permissions.


## Platform Showcase

### Homepage

A unified workspace for intelligent conversations, AI agents and connected workflows.

![Orqelys Homepage](docs/screenshots/homepage.png)

### AI Agents & Coding

Specialized AI agents for intelligent conversations, programming, research and problem-solving.

![AI Agents and Coding](docs/screenshots/AI%20agents%20and%20coding.png)

### External Application Integrations

Connect external applications to enable intelligent, real-world actions through a unified interface.

![External Integrations](docs/screenshots/External%20integrations.png)

### MCP & AI Tool Calling

Natural-language interaction with connected tools and external applications.

![MCP and Tool Calling](docs/screenshots/MCP%20and%20tool%20calling.png)

### Autonomous Workflow Automation

Centralized management of scheduled tasks, recurring workflows and execution history.

![Automation Dashboard](docs/screenshots/automation.png)

### Intelligent Task Execution

Background task processing with scheduling, approval mechanisms and execution monitoring.

![Automation Task](docs/screenshots/automation%20task.png)

### RAG & Document Intelligence

Context-aware document analysis powered by vector embeddings and semantic retrieval.

![RAG and Document Analysis](docs/screenshots/RAG%20and%20document%20analysis.png)

### SaaS Billing & Payments

Credit-based usage management and integrated payment infrastructure powered by Razorpay.

![Billing and Payments](docs/screenshots/payment.png)

---


## System Architecture

Orqelys follows a microservices architecture with independently organized services, centralized API routing and asynchronous background execution.

```mermaid
flowchart TD
    UI[React Frontend] --> GW[API Gateway]

    GW --> AUTH[Auth Service]
    GW --> CHAT[Chat Service]
    GW --> AGENT[Agent Service]
    GW --> BILL[Billing Service]
    GW --> AUTO[Automation Service]

    AUTH --> FB[Firebase]
    AUTH --> DB[(MongoDB Atlas)]
    CHAT --> DB
    BILL --> DB
    BILL --> PAY[Razorpay]

    AGENT --> DB
    AGENT --> LG[LangGraph Orchestration]
    LG --> LLM[Groq / Gemini / OpenRouter]
    LG --> MCP[MCP and Tool Calling]
    LG --> VECTOR[(Qdrant)]
    AGENT --> S3[AWS S3]

    AUTO --> DB
    AUTO --> QUEUE[Redis / BullMQ]
    QUEUE --> WORKER[Automation Worker]
    WORKER --> EXT[External Applications]
    MCP --> EXT
```

### Microservices

| Service | Port | Responsibility |
|---|---:|---|
| API Gateway | 8000 | Centralized API routing |
| Auth Service | 8001 | Authentication, user management and credits |
| Chat Service | 8002 | Conversations and message persistence |
| Agent Service | 8003 | AI agents, orchestration, RAG and tool execution |
| Billing Service | 8004 | Payments and credit purchases |
| Automation Service | 8005 | Integrations, scheduling and workflow management |
| Automation Worker | — | Asynchronous background execution |
| Redis | 6379 | Queues, rate limiting and supporting infrastructure |
| Frontend | 5173 | User interface |

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React.js, Vite, Tailwind CSS |
| Backend | Node.js, Express.js, REST APIs |
| AI Orchestration | LangGraph, LangChain, MCP, AI Tool Calling |
| AI Providers | Groq, Google Gemini, OpenRouter |
| Web Research | Tavily |
| Image Generation | Pollinations AI |
| Database | MongoDB Atlas |
| Vector Database | Qdrant Cloud |
| Cache & Queues | Redis (local), Upstash Redis (cloud), BullMQ |
| Cloud Hosting | Vercel (frontend), Render (backend microservices) |
| Authentication | Firebase Authentication, OAuth 2.0 |
| Cloud Storage | AWS S3 |
| Payments | Razorpay |
| Infrastructure | Docker, Docker Compose |
| Architecture | Microservices, API Gateway, Asynchronous Job Processing |

## Cloud Deployment

The React frontend runs on **Vercel** and routes same-origin API requests to the **Render** gateway, which forwards them to the backend microservices.

| Infrastructure | Role |
|---|---|
| MongoDB Atlas | Stores conversations, account records and automation history. |
| Upstash Redis and BullMQ | Redis supports cloud sessions, caching and job queues. BullMQ handles background jobs and schedules. |
| Qdrant Cloud | Stores and retrieves document embeddings for PDF analysis. |
| AWS S3 | Stores generated artifacts and serves downloads through signed links. |
| Firebase Authentication | Powers Google Sign-In for the Orqelys workspace. |

The project supports local execution with **Docker Compose** and live cloud execution using environment-specific service URLs, credentials and storage settings. Backend services expose `/health` and `/ready` checks. The frontend supports selective warm-up and retry during cloud cold starts. See the [deployment guide](docs/deployment.md) for setup and verification details.

### Deployment Limitations

- Free-tier services can take time to wake, which may also delay scheduled automations while the backend is inactive.
- Google application integrations require OAuth test-user authorization.
- Razorpay operates in test mode.
- External AI features depend on provider availability and quotas.

## Security & Reliability

- Firebase-based user authentication.
- OAuth 2.0 authorization for supported integrations.
- Encrypted external application credentials.
- Human-in-the-loop approval for sensitive actions.
- User-scoped conversations and connected accounts.
- Credit-based access control and rate limiting.
- Multi-provider AI fallback.
- Background workflow execution and status tracking.
- Environment-based secret management.

## Project Structure

```text
Orqelys/
├── backend/
│   ├── gateway/
│   ├── services/
│   │   ├── agent/
│   │   ├── auth/
│   │   ├── automation/
│   │   ├── billing/
│   │   └── chat/
│   ├── docker-compose.yml
│   └── docker-compose.local.yml
├── frontend/
├── .gitignore
├── README.md
└── start-local.ps1
```

## Getting Started

### Prerequisites

- Node.js and npm
- Docker Desktop and Docker Compose
- MongoDB Atlas
- Firebase project
- Required AI provider credentials
- Qdrant Cloud and AWS S3
- Razorpay test credentials
- OAuth credentials for external integrations

### 1. Clone the repository

```bash
git clone https://github.com/Atharv0721/Orqelys.git
cd Orqelys
```

### 2. Configure environment variables

Create a `.env` file from the `.env.example` template in each of the following directories:

- `backend/gateway`
- `backend/services/agent`
- `backend/services/auth`
- `backend/services/automation`
- `backend/services/billing`
- `backend/services/chat`
- `frontend`

Populate the files with your own service credentials and configuration.

Never commit actual environment files, API keys or private credentials.

### 3. Install frontend dependencies

```bash
npm --prefix frontend ci
```

### 4. Start backend services

Ensure Docker Desktop is running.

```bash
docker compose -f backend/docker-compose.yml -f backend/docker-compose.local.yml up -d --build
```

### 5. Start the frontend

```bash
npm --prefix frontend run dev
```

Open the application at:

```text
http://localhost:5173
```

### 6. Stop backend services

```bash
docker compose -f backend/docker-compose.yml -f backend/docker-compose.local.yml down
```

## Project Status

Orqelys is a functional, live-deployed **Agentic AI and Autonomous Workflow Automation Platform** under active development. It runs locally with Docker Compose and is available as a [live cloud demo](https://orqelys.vercel.app/).

Functional testing has covered the local stack, core AI workflows, and connected integrations using isolated fixtures where appropriate.

## Developer

**Atharv Gupta**

Full-Stack Development | Agentic AI | Modern AI Systems

[GitHub](https://github.com/Atharv0721)

---

<div align="center">

### Orqelys

**Think. Connect. Execute.**

Built at the intersection of Artificial Intelligence,
Software Engineering and Intelligent Automation.

</div>
