from pathlib import Path
from tqdm import tqdm
from llama_index.core import VectorStoreIndex, SimpleDirectoryReader, StorageContext
from llama_index.embeddings.ollama import OllamaEmbedding
from llama_index.llms.ollama import Ollama
import shutil

from .db import MetadataDB

class Indexer:
    def __init__(self, collection_name: str):
        self.collection_name = collection_name
        self.storage_dir = Path.home() / ".myrag" / "storage" / collection_name
        self.storage_dir.mkdir(parents=True, exist_ok=True)
        
        self.embed_model = OllamaEmbedding(model_name="nomic-embed-text")
        self.summary_llm = Ollama(model="qwen2.5:1.5b", temperature=0.3, request_timeout=90.0)
        self.db = MetadataDB(collection_name)

    def _generate_summary(self, text: str, filename: str) -> str:
        prompt = f"""
You are an expert document indexer. Read the content below and return a highly concise summary (1-2 sentences maximum) describing what this document is about and its main purpose.
This summary will be used to route user questions to the correct file, so focus on the core subject matter.
Do not use bullet points. Do not include raw data or extra preambles. Provide ONLY the concise summary text.

File: {filename}

Content:
{text[:7000]}
Summary:"""
        

        return self.summary_llm.complete(prompt).text.strip()

    def index_folder(self, folder: Path, force: bool = False):
        if force and self.storage_dir.exists():
            shutil.rmtree(self.storage_dir)
            self.storage_dir.mkdir(parents=True, exist_ok=True)

        print(f"📁 Indexing folder: {folder}")

        # Use file-based reader to avoid splitting issues for metadata
        reader = SimpleDirectoryReader(
            input_dir=str(folder),
            required_exts=[".txt", ".md", ".py", ".js", ".ts", ".go", ".pdf", ".html", ".docx", ".json"],
            exclude=[".git", "node_modules", "__pycache__", "venv", ".venv", "env", "dist", "build", "*.log"],
            recursive=True,
            filename_as_id=True,
        )
        
        from llama_index.core.node_parser import SentenceSplitter
        documents = reader.load_data()

        parser = SentenceSplitter(chunk_size=800, chunk_overlap=100)
        nodes = parser.get_nodes_from_documents(documents)

        print(f"Found {len(documents)} document chunks from files.")

        # Group by file to avoid duplicate summaries
        file_dict = {}
        for doc in documents:
            file_path = doc.metadata.get('file_path') or doc.metadata.get('file_name')
            if file_path:
                rel_path = Path(file_path).relative_to(folder)
                if str(rel_path) not in file_dict:
                    file_dict[str(rel_path)] = {
                        'full_text': '',
                        'file_path': file_path,
                        'rel_path': str(rel_path)
                    }
                file_dict[str(rel_path)]['full_text'] += doc.text + "\n\n"

        print(f"Unique files to summarize: {len(file_dict)}")

        # Summarize per actual file
        for rel_path, data in tqdm(file_dict.items(), desc="Summarizing files", unit="file"):
            try:
                last_modified = Path(data['file_path']).stat().st_mtime if Path(data['file_path']).exists() else 0
                
                summary = self._generate_summary(data['full_text'], rel_path)
                self.db.add_or_update_file(
                    data['file_path'], 
                    rel_path, 
                    summary, 
                    last_modified
                )
            except Exception as e:
                print(f"⚠️  Skipped {rel_path}: {e}")

        print("✅ File summaries stored in SQLite")

        # Vector Index (full content, can have chunks)
        print("🔍 Building vector index...")
        index = VectorStoreIndex.from_documents(
            nodes, 
            embed_model=self.embed_model, 
            show_progress=True
        )
        index.storage_context.persist(str(self.storage_dir))

        print(f"✅ Two-stage indexing completed for {self.collection_name}")