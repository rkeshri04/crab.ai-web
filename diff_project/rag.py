from pathlib import Path
import typer
from llama_index.core import VectorStoreIndex, StorageContext, load_index_from_storage
from llama_index.core.vector_stores import MetadataFilters, ExactMatchFilter
from llama_index.embeddings.ollama import OllamaEmbedding
from llama_index.llms.ollama import Ollama

from .db import MetadataDB


class RAG:
    def __init__(self, collection_name: str, model: str = "qwen2.5:7b"):
        self.collection_name = collection_name
        self.model = model
        self.storage_dir = Path.home() / ".myrag" / "storage" / collection_name

        if not self.storage_dir.exists():
            typer.echo("❌ No Context Map found. Run `myrag init` first.")
            raise typer.Exit()

        self.db = MetadataDB(collection_name)
        self.embed_model = OllamaEmbedding(model_name="nomic-embed-text")

        self.llm = Ollama(
            model=self.model,
            request_timeout=180.0,
            temperature=0.7,
            system_prompt="""You are a helpful assistant that answers questions 
based strictly on the provided document context. 
If the answer is not in the context, say so clearly.
Always be concise and cite which file your answer came from."""
        )

        storage_context = StorageContext.from_defaults(
            persist_dir=str(self.storage_dir)
        )
        self.index = load_index_from_storage(
            storage_context,
            embed_model=self.embed_model
        )

    def _expand_query(self, user_query: str) -> str:
        prompt = f"""Rewrite the following question as a precise description 
    of what type of document would contain the answer.

    Be specific about:
    - The document type (record, resume, invoice, manual, notes, etc.)
    - The subject matter or topic
    - Any specific entities, people, or objects mentioned

    Question: {user_query}

    Rewritten description (one sentence, no preamble):"""

        try:
            response = self.llm.complete(prompt)
            expanded = response.text.strip()
            if len(expanded) > 200:
                expanded = expanded.split(".")[0] + "."
            return expanded
        except Exception:
            return user_query  # fallback to original query if expansion fails

    def _get_file_chunks(self, rel_path: str, question: str) -> str:
        """
        Retrieve chunks from the vector index filtered to a specific file only.
        Uses file_path metadata key set by SimpleDirectoryReader.
        """
        try:
            # Find the full file_path from SQLite so we can match metadata exactly
            cursor = self.db.conn.execute(
                "SELECT file_path FROM files WHERE relative_path = ?",
                (rel_path,)
            )
            row = cursor.fetchone()
            if not row:
                return ""

            full_path = row[0]

            # Filter retrieval to this file only
            filters = MetadataFilters(
                filters=[
                    ExactMatchFilter(key="file_path", value=full_path)
                ]
            )

            retriever = self.index.as_retriever(
                similarity_top_k=6,
                filters=filters
            )

            nodes = retriever.retrieve(question)

            if not nodes:
                # Fallback: try file_name key in case metadata differs
                filters_fallback = MetadataFilters(
                    filters=[
                        ExactMatchFilter(
                            key="file_name",
                            value=Path(full_path).name
                        )
                    ]
                )
                retriever_fallback = self.index.as_retriever(
                    similarity_top_k=6,
                    filters=filters_fallback
                )
                nodes = retriever_fallback.retrieve(question)

            if not nodes:
                return ""

            return "\n\n".join(n.text for n in nodes)

        except Exception as e:
            typer.echo(f"   ⚠️  Error retrieving chunks for {rel_path}: {e}")
            return ""
        

    def _is_inventory_query(self, query: str) -> bool:
        """Detect queries about folder structure/counting rather than content."""
        inventory_words = [
            "how many", "list all", "what files",
            "what documents", "show all", "everything",
            "all files", "what do i have", "what's in"
        ]
        query_lower = query.lower()
        return any(word in query_lower for word in inventory_words)

    def start_chat(self):
        print(f"\n💬 myrag — {self.collection_name}")
        print(f"   Model: {self.model}")
        print("   Type 'exit' or Ctrl+C to quit\n")
        print("-" * 60)

        while True:
            try:
                question = input("\nYou: ").strip()

                if not question:
                    continue

                if question.lower() in ['exit', 'quit', 'q']:
                    print("👋 Goodbye!")
                    break

                # ── Inventory shortcut (bypass RAG entirely) ─────────────
                if self._is_inventory_query(question):
                    all_files = self.db.get_all_files()
                    print(f"\n📂 Your indexed files ({len(all_files)}):")
                    for path, summary in all_files:
                        first_line = summary.split("\n")[0] if summary else "No summary"
                        print(f"   • {path}")
                        print(f"     {first_line[:80]}")
                    print("\n" + "-" * 60)
                    continue

                # ── Stage 1: Expand query + find relevant files ──────────
                print("\n🔍 Understanding query...", flush=True)
                expanded_query = self._expand_query(question)
                print(f"   → {expanded_query}")

                print("📚 Searching library...", flush=True)
                relevant_files = self.db.get_top_relevant(expanded_query)

                if not relevant_files:
                    print("\n❌ No relevant files found for that question.")
                    print("   Try rephrasing or check that your folder is indexed.")
                    continue

                print(f"   → Found {len(relevant_files)} relevant file(s)")
                for rel_path, summary in relevant_files:
                    print(f"      • {rel_path}")
                    print(f"        {summary[:80]}...")

                # ── Stage 2: Read each file, accumulate context ──────────
                file_contexts = []
                used_files = []

                for i, (rel_path, summary) in enumerate(relevant_files, 1):
                    print(f"\n📄 [{i}/{len(relevant_files)}] Retrieving relevant chunks: {rel_path}", flush=True)

                    chunks = self._get_file_chunks(rel_path, question)
                    if not chunks:
                        print(f"   ⚠️  No content retrieved, skipping")
                        continue

                    file_contexts.append(f"--- File: {rel_path} ---\n{chunks}")
                    used_files.append(rel_path)

                if not file_contexts:
                    print("\n❌ Could not retrieve content from relevant files.")
                    continue

                full_context = "\n\n".join(file_contexts)

                # ── Generate answer with streaming ───────────────────────
                print("\n🤖 Assistant: ", end="", flush=True)

                answer_prompt = f"""Answer the question based on the context below.
Be helpful and concise. If the answer spans multiple files, synthesize them.
If the context doesn't contain the answer, say "I couldn't find that in your documents."

Question: {question}

Context:
{full_context}

Answer:"""

                stream = self.llm.stream_complete(answer_prompt)
                for chunk in stream:
                    text = chunk.delta if hasattr(chunk, 'delta') else str(chunk)
                    print(text, end="", flush=True)

                # ── Sources ───────────────────────────────────────────────
                print(f"\n\n📎 Sources ({len(used_files)}):")
                for i, f in enumerate(used_files, 1):
                    print(f"   {i}. {f}")

                print("\n" + "-" * 60)

            except KeyboardInterrupt:
                print("\n\n👋 Goodbye!")
                break

            except Exception as e:
                print(f"\n❌ Error: {e}")
                print("   If this keeps happening, try re-indexing with `myrag init --force`")

    def close(self):
        self.db.close()