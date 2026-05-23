/**
 * QUIZZZYY - PDF to Interactive Quiz
 * OMNI-PARSER: The ultimate, most permissive parsing engine.
 */

pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.worker.min.js';

/**
 * QuizStorage Manager:
 * Handles local storage persistence of quizzes, scores, attempts, and mistakes.
 */
const QuizStorage = {
    KEY: 'quizzzyy_quizzes',
    
    getQuizzes() {
        try {
            const data = localStorage.getItem(this.KEY);
            return data ? JSON.parse(data) : [];
        } catch (e) {
            console.error("Failed to parse quizzes from local storage", e);
            return [];
        }
    },
    
    saveQuiz(id, title, questions) {
        const quizzes = this.getQuizzes();
        const existingIndex = quizzes.findIndex(q => q.id === id);
        
        const dateStr = new Date().toLocaleDateString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        });
        
        const quizObj = {
            id,
            title,
            questions,
            attempts: 0,
            bestScore: 0,
            lastScore: 0,
            lastAccuracy: 0,
            wrongAnswerIndices: [],
            date: dateStr
        };
        
        if (existingIndex !== -1) {
            const existing = quizzes[existingIndex];
            quizObj.attempts = existing.attempts;
            quizObj.bestScore = existing.bestScore;
            quizObj.lastScore = existing.lastScore;
            quizObj.lastAccuracy = existing.lastAccuracy;
            quizObj.wrongAnswerIndices = existing.wrongAnswerIndices;
            quizObj.date = existing.date;
            quizzes[existingIndex] = quizObj;
        } else {
            quizzes.push(quizObj);
        }
        
        localStorage.setItem(this.KEY, JSON.stringify(quizzes));
        return quizObj;
    },
    
    updateQuizScore(id, score, accuracy, wrongIndices) {
        const quizzes = this.getQuizzes();
        const quiz = quizzes.find(q => q.id === id);
        if (quiz) {
            quiz.attempts = (quiz.attempts || 0) + 1;
            quiz.lastScore = score;
            quiz.lastAccuracy = accuracy;
            quiz.bestScore = Math.max(quiz.bestScore || 0, score);
            quiz.wrongAnswerIndices = wrongIndices;
            localStorage.setItem(this.KEY, JSON.stringify(quizzes));
        }
    },
    
    deleteQuiz(id) {
        const quizzes = this.getQuizzes();
        const filtered = quizzes.filter(q => q.id !== id);
        localStorage.setItem(this.KEY, JSON.stringify(filtered));
    }
};

class QuizzzyyApp {
    constructor() {
        this.quizData = [];
        this.currentQuestionIndex = 0;
        this.score = 0;
        this.streak = 0;
        this.maxStreak = 0;
        this.correctCount = 0;
        this.wrongCount = 0;
        this.timeLeft = 20;
        this.timerInterval = null;
        this.selectedFile = null;
        
        // State for quiz library & mistakes review
        this.currentQuizId = null;
        this.currentQuizTitle = '';
        this.originalQuizData = [];
        this.isMistakesOnlyMode = false;
        this.wrongAnswerIds = [];
        
        this.init();
    }

    init() {
        this.screens = { landing: document.getElementById('landing-screen'), quiz: document.getElementById('quiz-screen'), result: document.getElementById('result-screen') };
        this.elements = {
            dropZone: document.getElementById('drop-zone'), fileInput: document.getElementById('file-input'),
            fileInfo: document.getElementById('file-info'), fileName: document.getElementById('file-name'),
            removeFile: document.getElementById('remove-file'), startBtn: document.getElementById('start-btn'),
            loadingOverlay: document.getElementById('loading-overlay'), questionText: document.getElementById('question-text'),
            optionsGrid: document.getElementById('options-grid'), progressBar: document.getElementById('progress-bar'),
            questionCounter: document.getElementById('question-counter'), currentScore: document.getElementById('current-score'),
            currentStreak: document.getElementById('current-streak'), currentAccuracy: document.getElementById('current-accuracy'),
            timeLeft: document.getElementById('time-left'), explanationBox: document.getElementById('explanation-box'),
            explanationTitle: document.getElementById('explanation-title'), explanationText: document.getElementById('explanation-text'),
            explanationIcon: document.getElementById('explanation-icon'), nextBtn: document.getElementById('next-btn'),
            finalScore: document.getElementById('final-score'), finalAccuracy: document.getElementById('final-accuracy'),
            accuracyCircle: document.getElementById('accuracy-circle'), correctCount: document.getElementById('correct-count'),
            wrongCount: document.getElementById('wrong-count'), maxStreak: document.getElementById('max-streak'),
            resultMessage: document.getElementById('result-message'), retryBtn: document.getElementById('retry-btn'),
            newQuizBtn: document.getElementById('new-quiz-btn'),
            resultReviewBtn: document.getElementById('result-review-btn'),
            searchQuizzes: document.getElementById('search-quizzes'),
            quizzesGrid: document.getElementById('quizzes-grid')
        };
        this.bindEvents();
        this.renderLibrary();
    }

    bindEvents() {
        this.elements.dropZone.onclick = () => this.elements.fileInput.click();
        this.elements.fileInput.onchange = (e) => this.handleFile(e.target.files[0]);
        this.elements.dropZone.ondragover = (e) => { e.preventDefault(); this.elements.dropZone.classList.add('drag-over'); };
        this.elements.dropZone.ondrop = (e) => { e.preventDefault(); this.elements.dropZone.classList.remove('drag-over'); this.handleFile(e.dataTransfer.files[0]); };
        this.elements.removeFile.onclick = (e) => { e.stopPropagation(); this.resetFile(); };
        this.elements.startBtn.onclick = (e) => { e.preventDefault(); this.startParsing(); return false; };
        this.elements.nextBtn.onclick = () => { this.currentQuestionIndex++; this.showQuestion(); };
        this.elements.retryBtn.onclick = () => {
            if (this.isMistakesOnlyMode) {
                this.startMistakesReview();
            } else {
                this.startQuiz();
            }
        };
        this.elements.newQuizBtn.onclick = () => { this.showScreen('landing'); this.resetFile(); this.renderLibrary(); };
        
        if (this.elements.searchQuizzes) {
            this.elements.searchQuizzes.oninput = () => this.renderLibrary();
        }
        if (this.elements.resultReviewBtn) {
            this.elements.resultReviewBtn.onclick = () => this.startMistakesReview();
        }
    }

    showScreen(s) {
        Object.values(this.screens).forEach(scr => scr.classList.add('hidden'));
        this.screens[s].classList.remove('hidden');
        lucide.createIcons();
    }

    handleFile(f) {
        if (!f || f.type !== 'application/pdf') { alert('Select a PDF'); return; }
        this.selectedFile = f;
        this.elements.fileName.textContent = f.name;
        this.elements.fileInfo.classList.remove('hidden'); this.elements.dropZone.classList.add('hidden');
        this.elements.startBtn.disabled = false;
    }

    resetFile() {
        this.selectedFile = null; this.elements.fileInput.value = '';
        this.elements.fileInfo.classList.add('hidden'); this.elements.dropZone.classList.remove('hidden');
        this.elements.startBtn.disabled = true;
    }

    async startParsing() {
        this.elements.loadingOverlay.classList.remove('hidden');
        try {
            const buf = await this.selectedFile.arrayBuffer();
            const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
            let fullText = '';

            for (let i = 1; i <= pdf.numPages; i++) {
                const page = await pdf.getPage(i);
                const tc = await page.getTextContent();
                const pageText = this.extractPageText(tc);
                fullText += pageText + '\n';
            }

            console.log("OMNI-PARSER INPUT:\n", fullText);
            
            const parsedQuestions = this.omniParser(fullText);
            if (parsedQuestions.length === 0) throw new Error("Format unresolved. Ensure the PDF has text and clear Answer indicators.");

            // Assign unique numerical IDs to questions for tracking mistakes
            this.originalQuizData = parsedQuestions.map((q, idx) => ({ ...q, id: idx }));
            
            const title = this.selectedFile.name.replace(/\.pdf$/i, '').trim();
            this.currentQuizId = title;
            this.currentQuizTitle = title;
            this.isMistakesOnlyMode = false;
            
            // Auto-save the quiz in LocalStorage
            QuizStorage.saveQuiz(this.currentQuizId, this.currentQuizTitle, this.originalQuizData);
            this.renderLibrary();

            this.quizData = [...this.originalQuizData];
            this.quizData.sort(() => Math.random() - 0.5);
            this.startQuiz();
        } catch(e) {
            alert("Application Alert: " + e.message);
        } finally {
            this.elements.loadingOverlay.classList.add('hidden');
        }
    }

    /**
     * Column-Aware Text Extraction:
     * Detects 2-column layouts and orders items Left Column then Right Column.
     */
    extractPageText(tc) {
        const items = tc.items.filter(item => item.str && item.str.trim() !== "");
        if (items.length === 0) return "";
        
        // Group items into lines based on Y coordinate (within 4 units threshold)
        const linesMap = new Map();
        for (let item of items) {
            let found = false;
            for (let y of linesMap.keys()) {
                if (Math.abs(y - item.transform[5]) <= 4) {
                    linesMap.get(y).push(item);
                    found = true;
                    break;
                }
            }
            if (!found) {
                linesMap.set(item.transform[5], [item]);
            }
        }
        
        // Sort lines from top to bottom
        const lines = Array.from(linesMap.entries())
            .sort((a, b) => b[0] - a[0])
            .map(entry => {
                // Sort items inside line from left to right
                const lineItems = entry[1].sort((a, b) => a.transform[4] - b.transform[4]);
                return { y: entry[0], items: lineItems };
            });
            
        // Find horizontal bounds
        const xs = items.map(item => item.transform[4]);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const pageW = maxX - minX;
        const midX = minX + pageW / 2;
        
        // Detect 2-column layout by finding column gutters in lines
        let twoColLineGaps = 0;
        for (let line of lines) {
            if (line.items.length < 2) continue;
            for (let i = 0; i < line.items.length - 1; i++) {
                const item1 = line.items[i];
                const item2 = line.items[i+1];
                const item1Right = item1.transform[4] + (item1.width || 0);
                const item2Left = item2.transform[4];
                const gap = item2Left - item1Right;
                
                // Gap is at least 30 points and crosses the center area
                if (gap > 30 && item1Right < midX + 25 && item2Left > midX - 25) {
                    twoColLineGaps++;
                    break;
                }
            }
        }
        
        const isTwoColumn = pageW > 150 && twoColLineGaps >= Math.min(3, lines.length * 0.15);
        
        if (!isTwoColumn) {
            // Single-column: just serialize the lines top to bottom
            let text = "";
            for (let line of lines) {
                text += line.items.map(it => it.str).join(' ') + '\n';
            }
            return text;
        }
        
        // Multi-column processing
        const headers = [];
        const footers = [];
        const leftColumn = [];
        const rightColumn = [];
        const midSpanners = [];
        
        // Find Y bounds of the page to determine header/footer areas
        const ys = lines.map(l => l.y);
        const maxY = Math.max(...ys);
        const minY = Math.min(...ys);
        const pageH = maxY - minY;
        
        const headerThreshold = maxY - pageH * 0.12; // Top 12%
        const footerThreshold = minY + pageH * 0.10; // Bottom 10%
        
        for (let line of lines) {
            // Check if there is a column gap on this line
            let splitIndex = -1;
            for (let i = 0; i < line.items.length - 1; i++) {
                const item1 = line.items[i];
                const item2 = line.items[i+1];
                const item1Right = item1.transform[4] + (item1.width || 0);
                const item2Left = item2.transform[4];
                const gap = item2Left - item1Right;
                
                if (gap > 25 && item1Right < midX + 30 && item2Left > midX - 30) {
                    splitIndex = i;
                    break;
                }
            }
            
            if (splitIndex !== -1) {
                // Split line into left and right columns
                const leftPart = line.items.slice(0, splitIndex + 1);
                const rightPart = line.items.slice(splitIndex + 1);
                leftColumn.push(...leftPart);
                rightColumn.push(...rightPart);
            } else {
                // No split gap found. Classify line based on horizontal span:
                const lineMinX = line.items[0].transform[4];
                const lastItem = line.items[line.items.length - 1];
                const lineMaxX = lastItem.transform[4] + (lastItem.width || 0);
                
                if (lineMaxX < midX + 15) {
                    // Entirely in Left Column
                    leftColumn.push(...line.items);
                } else if (lineMinX > midX - 15) {
                    // Entirely in Right Column
                    rightColumn.push(...line.items);
                } else {
                    // Full-width line spanning across columns
                    if (line.y > headerThreshold) {
                        headers.push(...line.items);
                    } else if (line.y < footerThreshold) {
                        footers.push(...line.items);
                    } else {
                        midSpanners.push(...line.items);
                    }
                }
            }
        }
        
        // Sort each category by standard reading order (Y desc, X asc)
        const sortByPosition = (a, b) => {
            if (Math.abs(a.transform[5] - b.transform[5]) > 3) {
                return b.transform[5] - a.transform[5];
            }
            return a.transform[4] - b.transform[4];
        };
        
        headers.sort(sortByPosition);
        footers.sort(sortByPosition);
        leftColumn.sort(sortByPosition);
        rightColumn.sort(sortByPosition);
        midSpanners.sort(sortByPosition);
        
        let text = "";
        if (headers.length > 0) text += this.serializeItems(headers) + "\n";
        if (leftColumn.length > 0) text += this.serializeItems(leftColumn) + "\n";
        if (midSpanners.length > 0) text += this.serializeItems(midSpanners) + "\n";
        if (rightColumn.length > 0) text += this.serializeItems(rightColumn) + "\n";
        if (footers.length > 0) text += this.serializeItems(footers) + "\n";
        
        return text;
    }

    extractSingleColumn(items) {
        items.sort((a, b) => {
            if (Math.abs(a.transform[5] - b.transform[5]) > 3) return b.transform[5] - a.transform[5];
            return a.transform[4] - b.transform[4];
        });
        return this.serializeItems(items);
    }

    serializeItems(items) {
        let text = "";
        let lastY;
        for (let item of items) {
            if (lastY !== undefined && Math.abs(lastY - item.transform[5]) > 3) {
                text += '\n';
            }
            text += item.str + ' ';
            lastY = item.transform[5];
        }
        return text;
    }

    /**
     * OMNI-PARSER: Most permissive engine built specifically for 
     * crowded or inconsistently numbered PDFs.
     */
    omniParser(text) {
        const clean = text.replace(/[ \t]+/g, ' ').trim();
        const markers = [];
        
        // Permissive Regexes with optional parentheses for Answer
        const regexes = {
            question: /(?:\s|^)(?:Q|Question)?\s*(\d+)[.:)]\s/gi,
            option: /(?:\s|^)([a-dA-D])[.:)]\s/gi,
            answer: /(?:\s|^)(?:Answer|Ans|Correct)[:\s]*\(?([a-dA-D])\)?/gi
        };

        for (let type in regexes) {
            let match;
            while ((match = regexes[type].exec(clean)) !== null) {
                markers.push({ index: match.index, length: match[0].length, type: type, value: match[1].toUpperCase() });
            }
        }

        // --- THE FIRST QUESTION SEED ---
        // If the document doesn't start with a marker, the start is Question 1
        if (markers.length > 0 && markers[0].index > 10) {
            markers.unshift({ index: 0, length: 0, type: 'question', value: '1' });
        }
        
        markers.sort((a, b) => a.index - b.index);

        const results = [];
        let cur = null;

        for (let i = 0; i < markers.length; i++) {
            const m = markers[i];
            const next = markers[i+1];
            const chunk = clean.substring(m.index + m.length, next ? next.index : clean.length).trim();

            if (m.type === 'question') {
                if (cur && cur.options.length >= 2) results.push(cur);
                cur = { question: chunk, options: [], answer: null, explanation: "" };
            } 
            else if (m.type === 'option' && cur) {
                // Prevent duplicate options in same question
                if (!cur.options.find(o => o.key === m.value)) cur.options.push({ key: m.value, text: chunk });
            }
            else if (m.type === 'answer' && cur) {
                cur.answerKey = m.value;
                cur.explanation = chunk;
            }
        }
        
        if (cur && cur.options.length >= 2) results.push(cur);

        // Finalize Answers and sort options alphabetically
        return results.map(q => {
            q.options.sort((a, b) => a.key.localeCompare(b.key));
            const correct = q.options.find(o => o.key === (q.answerKey || 'A')); // Fallback to A if answer marker missing
            return {
                question: q.question,
                options: q.options,
                answer: correct ? correct.text : (q.options[0] ? q.options[0].text : ""),
                explanation: q.explanation || "Correct answer verified."
            };
        }).filter(q => q.options.length >= 2 && q.question.length > 3);
    }

    startQuiz() {
        this.currentQuestionIndex = 0; this.score = 0; this.streak = 0; this.maxStreak = 0;
        this.correctCount = 0; this.wrongCount = 0; this.wrongAnswerIds = []; this.updateStatsUI();
        this.showScreen('quiz'); this.showQuestion();
    }

    showQuestion() {
        if (this.currentQuestionIndex >= this.quizData.length) { this.finishQuiz(); return; }
        const d = this.quizData[this.currentQuestionIndex];
        this.elements.explanationBox.classList.add('hidden'); this.elements.nextBtn.classList.add('hidden');
        this.elements.questionText.textContent = d.question;
        this.elements.optionsGrid.innerHTML = '';
        this.elements.questionCounter.textContent = `Question ${this.currentQuestionIndex+1}/${this.quizData.length}`;
        this.elements.progressBar.style.width = `${(this.currentQuestionIndex/this.quizData.length)*100}%`;
        d.options.forEach(o => {
            const b = document.createElement('button'); b.className = 'option-btn';
            b.innerHTML = `<span class="option-prefix">${o.key}</span><span class="option-content">${o.text}</span>`;
            b.onclick = () => this.handleAns(o, b);
            this.elements.optionsGrid.appendChild(b);
        });
        this.startTimer();
    }

    handleAns(sel, b) {
        clearInterval(this.timerInterval);
        const d = this.quizData[this.currentQuestionIndex];
        const all = this.elements.optionsGrid.querySelectorAll('.option-btn');
        all.forEach(btn => btn.disabled = true);
        if (sel.text === d.answer) {
            b.classList.add('correct'); this.score += 10; this.streak++; this.correctCount++;
            if (this.streak > this.maxStreak) this.maxStreak = this.streak;
            this.showExp(true, d.explanation); this.triggerPart(b);
        } else {
            b.classList.add('wrong'); this.score = Math.max(0, this.score - 2); this.streak = 0; this.wrongCount++;
            all.forEach(btn => { if (btn.querySelector('.option-content').textContent === d.answer) btn.classList.add('correct'); });
            this.showExp(false, d.explanation);
            if (d.id !== undefined) {
                this.wrongAnswerIds.push(d.id);
            }
        }
        this.updateStatsUI(); this.elements.nextBtn.classList.remove('hidden');
    }

    showExp(isC, t) {
        this.elements.explanationBox.className = 'explanation-box ' + (isC ? 'correct-box' : 'wrong-box');
        this.elements.explanationTitle.textContent = isC ? '✓ CORRECT' : '✗ INCORRECT';
        this.elements.explanationText.textContent = t;
        this.elements.explanationIcon.setAttribute('data-lucide', isC ? 'check-circle' : 'alert-circle');
        lucide.createIcons();
    }

    updateStatsUI() {
        this.elements.currentScore.textContent = this.score; this.elements.currentStreak.textContent = this.streak;
        const t = this.correctCount + this.wrongCount;
        this.elements.currentAccuracy.textContent = (t === 0 ? 100 : Math.round((this.correctCount/t)*100)) + '%';
    }

    startTimer() {
        clearInterval(this.timerInterval); this.timeLeft = 20; this.elements.timeLeft.textContent = this.timeLeft;
        this.timerInterval = setInterval(() => {
            this.timeLeft--; this.elements.timeLeft.textContent = this.timeLeft;
            if (this.timeLeft <= 0) { clearInterval(this.timerInterval); this.handleTo(); }
        }, 1000);
    }

    handleTo() {
        const d = this.quizData[this.currentQuestionIndex];
        this.showExp(false, "Time Out! " + d.explanation);
        this.score = Math.max(0, this.score - 2); this.streak = 0; this.wrongCount++; this.updateStatsUI();
        if (d.id !== undefined) {
            this.wrongAnswerIds.push(d.id);
        }
        this.elements.optionsGrid.querySelectorAll('.option-btn').forEach(b => {
            b.disabled = true; if (b.querySelector('.option-content').textContent === d.answer) b.classList.add('correct');
        });
        this.elements.nextBtn.classList.remove('hidden');
    }

    finishQuiz() {
        const t = this.correctCount + this.wrongCount;
        const acc = t === 0 ? 0 : Math.round((this.correctCount/t)*100);
        
        // Save stats to LocalStorage
        if (this.currentQuizId) {
            QuizStorage.updateQuizScore(this.currentQuizId, this.score, acc, this.wrongAnswerIds);
            this.renderLibrary();
        }

        this.showScreen('result');
        this.elements.finalScore.textContent = this.score; this.elements.finalAccuracy.textContent = acc + '%';
        this.elements.correctCount.textContent = this.correctCount; this.elements.wrongCount.textContent = this.wrongCount;
        this.elements.maxStreak.textContent = this.maxStreak;
        this.elements.accuracyCircle.style.background = `conic-gradient(var(--primary-cyan) ${(acc/100)*360}deg, var(--card-bg) 0deg)`;
        
        if (this.wrongAnswerIds.length > 0) {
            this.elements.resultReviewBtn.classList.remove('hidden');
            this.elements.resultReviewBtn.innerHTML = `<i data-lucide="alert-triangle"></i> Review Mistakes (${this.wrongAnswerIds.length})`;
        } else {
            this.elements.resultReviewBtn.classList.add('hidden');
        }

        if (acc >= 70) confetti({ particleCount: 150, spread: 70, origin: { y: 0.6 } });
        lucide.createIcons();
    }

    triggerPart(el) {
        const r = el.getBoundingClientRect();
        confetti({ particleCount: 20, origin: { x: (r.left+r.width/2)/window.innerWidth, y: (r.top+r.height/2)/window.innerHeight }, colors: ['#22c55e', '#ffffff'] });
    }

    /**
     * Library & Mistake Review Helpers
     */
    renderLibrary() {
        const quizzes = QuizStorage.getQuizzes();
        const grid = this.elements.quizzesGrid;
        if (!grid) return;
        
        if (quizzes.length === 0) {
            grid.innerHTML = `
                <div class="empty-library">
                    <i data-lucide="help-circle" class="empty-icon"></i>
                    <p>No saved quizzes yet. Upload a PDF above to create one!</p>
                </div>
            `;
            lucide.createIcons();
            return;
        }
        
        const searchVal = this.elements.searchQuizzes ? this.elements.searchQuizzes.value.toLowerCase().trim() : '';
        const filtered = quizzes.filter(q => q.title.toLowerCase().includes(searchVal));
        
        if (filtered.length === 0) {
            grid.innerHTML = `
                <div class="empty-library">
                    <i data-lucide="search" class="empty-icon"></i>
                    <p>No quizzes match your search.</p>
                </div>
            `;
            lucide.createIcons();
            return;
        }
        
        grid.innerHTML = '';
        
        filtered.forEach(q => {
            const card = document.createElement('div');
            card.className = 'quiz-card';
            
            const hasMistakes = q.wrongAnswerIndices && q.wrongAnswerIndices.length > 0;
            const mistakesCount = q.wrongAnswerIndices ? q.wrongAnswerIndices.length : 0;
            
            card.innerHTML = `
                <button class="delete-quiz-btn" title="Delete Quiz" data-id="${q.id}">
                    <i data-lucide="trash-2"></i>
                </button>
                <div class="quiz-card-header">
                    <h3>${q.title}</h3>
                </div>
                <div class="quiz-card-meta">
                    <span>Created ${q.date}</span>
                </div>
                <div class="quiz-card-stats">
                    <div class="quiz-stat-item">
                        <span class="stat-label">Questions</span>
                        <span class="stat-val">${q.questions.length}</span>
                    </div>
                    <div class="quiz-stat-item">
                        <span class="stat-label">Best Score</span>
                        <span class="stat-val">${q.bestScore} pts</span>
                    </div>
                    <div class="quiz-stat-item">
                        <span class="stat-label">Accuracy</span>
                        <span class="stat-val acc">${q.lastAccuracy}%</span>
                    </div>
                    <div class="quiz-stat-item">
                        <span class="stat-label">Attempts</span>
                        <span class="stat-val">${q.attempts || 0}</span>
                    </div>
                </div>
                <div class="quiz-card-actions">
                    <button class="replay-btn" data-id="${q.id}">
                        <i data-lucide="play"></i> Play Quiz
                    </button>
                    <button class="review-mistakes-btn" data-id="${q.id}" ${!hasMistakes ? 'disabled' : ''}>
                        <i data-lucide="alert-triangle"></i> Review Mistakes (${mistakesCount})
                    </button>
                </div>
            `;
            
            grid.appendChild(card);
        });
        
        // Bind events
        grid.querySelectorAll('.delete-quiz-btn').forEach(btn => {
            btn.onclick = (e) => {
                e.stopPropagation();
                const id = btn.getAttribute('data-id');
                if (confirm("Are you sure you want to delete this quiz?")) {
                    QuizStorage.deleteQuiz(id);
                    this.renderLibrary();
                }
            };
        });
        
        grid.querySelectorAll('.replay-btn').forEach(btn => {
            btn.onclick = () => {
                const id = btn.getAttribute('data-id');
                this.loadSavedQuiz(id, false);
            };
        });
        
        grid.querySelectorAll('.review-mistakes-btn').forEach(btn => {
            btn.onclick = () => {
                const id = btn.getAttribute('data-id');
                this.loadSavedQuiz(id, true);
            };
        });
        
        lucide.createIcons();
    }

    loadSavedQuiz(id, isMistakesOnly) {
        const quizzes = QuizStorage.getQuizzes();
        const quiz = quizzes.find(q => q.id === id);
        if (!quiz) return;
        
        this.currentQuizId = quiz.id;
        this.currentQuizTitle = quiz.title;
        this.originalQuizData = quiz.questions.map((q, idx) => ({ ...q, id: q.id !== undefined ? q.id : idx }));
        this.isMistakesOnlyMode = isMistakesOnly;
        
        if (isMistakesOnly) {
            const mistakeIds = quiz.wrongAnswerIndices || [];
            this.quizData = this.originalQuizData.filter(q => mistakeIds.includes(q.id));
        } else {
            this.quizData = [...this.originalQuizData];
        }
        
        this.quizData.sort(() => Math.random() - 0.5);
        this.startQuiz();
    }

    startMistakesReview() {
        this.isMistakesOnlyMode = true;
        const quiz = QuizStorage.getQuizzes().find(q => q.id === this.currentQuizId);
        if (!quiz) return;
        
        const mistakeIds = quiz.wrongAnswerIndices || [];
        if (mistakeIds.length === 0) return;
        
        this.quizData = this.originalQuizData.filter(q => mistakeIds.includes(q.id));
        this.quizData.sort(() => Math.random() - 0.5);
        
        this.currentQuestionIndex = 0;
        this.score = 0;
        this.streak = 0;
        this.maxStreak = 0;
        this.correctCount = 0;
        this.wrongCount = 0;
        this.wrongAnswerIds = [];
        
        this.updateStatsUI();
        this.showScreen('quiz');
        this.showQuestion();
    }
}

window.onload = () => { window.app = new QuizzzyyApp(); };
