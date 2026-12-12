# myrag

**The local RAG tool that actually works.**

A simple, fast, and effective two-stage Retrieval-Augmented Generation system for your local folders — built for developers and power users who are tired of broken naive RAG.

![Demo](https://github.com/yourusername/myrag/assets/demo.gif) <!-- Add a GIF later -->

---

## Why myrag?

Most local RAG tools disappoint. They throw all your documents into one vector database, retrieve noisy chunks, and hallucinate.

**myrag uses a smarter two-stage approach:**

- **Stage 1**: Semantic file routing using AI-generated summaries (stored in SQLite)
- **Stage 2**: Targeted chunk retrieval only from the most relevant files

This dramatically reduces noise, improves accuracy, and feels much more reliable.

### Key Features

- Extremely simple CLI: `myrag init` → `myrag chat`
- Two-stage retrieval (file-level + chunk-level)
- Smart early stopping (stops reading files once enough context is found)
- Built-in inventory mode (`"show all files"`, `"how many notes"`, etc.)
- Query expansion for better retrieval
- Streamlit Inspector dashboard for debugging
- Works great with codebases, notes, PDFs, research papers, etc.
- Lightweight and runs fully locally with Ollama

---

## Installation

### Prerequisites

- [Ollama](https://ollama.com) installed and running
- Python 3.10+

### Install myrag

```bash
pip install myrag