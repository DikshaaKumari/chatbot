import os
import shutil
from fastapi import FastAPI, File, UploadFile, Form
from fastapi.responses import JSONResponse, HTMLResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
import uvicorn
from rag import ingest_document, retrieve_context
import json

app = FastAPI(title="EduBot RAG")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
FRONTEND_DIR = os.path.join(BASE_DIR, "frontend")

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serve static files from frontend folder
app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")

UPLOAD_DIR = "uploads"
os.makedirs(UPLOAD_DIR, exist_ok=True)

# ---------------- Endpoints ----------------

@app.get("/")
async def root():
    with open(os.path.join(FRONTEND_DIR, "index.html"), "r", encoding="utf-8") as f:
        html = f.read()
    return HTMLResponse(html)

@app.post("/upload")
async def upload_document(file: UploadFile = File(...)):
    temp_path = os.path.join(UPLOAD_DIR, file.filename)
    with open(temp_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
    try:
        chunks = ingest_document(temp_path, file.filename)
        return JSONResponse({"message": f"Ingested '{file.filename}' ({chunks} chunks)."})
    except Exception as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    finally:
        os.remove(temp_path)

@app.get("/documents")
async def list_documents():
    """Return unique document sources."""
    from rag import vectorstore
    results = vectorstore.get()
    sources = set()
    if results and 'metadatas' in results:
        for meta in results['metadatas']:
            if meta and 'source' in meta:
                sources.add(meta['source'])
    return {"documents": sorted(list(sources))}

@app.post("/chat/stream")
async def chat_stream(query: str = Form(...), model: str = Form("gemini")):
    # Retrieve context
    context = retrieve_context(query)
    if not context:
        async def err_gen():
            yield f"data: {json.dumps({'error': 'No documents uploaded. Please upload some first.'})}\n\n"
        return StreamingResponse(err_gen(), media_type="text/event-stream")

    context_text = "\n\n---\n\n".join(context)
    prompt = f"""You are a helpful school assistant. Answer the question **only** based on the provided context.
If the answer cannot be found, say "I don't have enough information." Do not make up facts.

Context:
{context_text}

Question: {query}
Answer:"""

    async def token_generator():
        try:
            if model == "deepseek":
                from openai import OpenAI
                client = OpenAI(
                    api_key=os.getenv("DEEPSEEK_API_KEY"),
                    base_url="https://api.deepseek.com/v1"
                )
                response = client.chat.completions.create(
                    model="deepseek-chat",
                    messages=[{"role": "user", "content": prompt}],
                    stream=True,
                    temperature=0.3
                )
                for chunk in response:
                    delta = chunk.choices[0].delta.content or ""
                    if delta:
                        yield f"data: {json.dumps({'token': delta})}\n\n"
            else:
                import google.generativeai as genai
                genai.configure(api_key=os.getenv("GEMINI_API_KEY"))
                gemini_model = genai.GenerativeModel("gemini-2.0-flash")
                response = gemini_model.generate_content(prompt, stream=True)
                for chunk in response:
                    if chunk.text:
                        yield f"data: {json.dumps({'token': chunk.text})}\n\n"
            yield f"data: {json.dumps({'done': True})}\n\n"
        except Exception as e:
            yield f"data: {json.dumps({'error': str(e)})}\n\n"

    return StreamingResponse(token_generator(), media_type="text/event-stream")

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)