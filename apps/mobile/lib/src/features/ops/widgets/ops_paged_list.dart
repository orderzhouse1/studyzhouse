import "package:flutter/material.dart";

import "../../../core/widgets/empty_state.dart";
import "../../../core/widgets/error_state.dart";
import "../data/ops_models.dart";
import "ops_widgets.dart";

typedef PageFetcher<T> = Future<Paged<T>> Function(int page);

/// Server-paginated list with pull-to-refresh, infinite scroll, skeleton,
/// empty and retryable error states. Call [OpsPagedListState.reload] (via a
/// GlobalKey) when filters change.
class OpsPagedList<T> extends StatefulWidget {
  const OpsPagedList({
    required this.fetch,
    required this.itemBuilder,
    required this.emptyTitle,
    this.emptySubtitle,
    this.emptyIcon = Icons.inbox_outlined,
    this.header,
    super.key,
  });

  final PageFetcher<T> fetch;
  final Widget Function(BuildContext context, T item) itemBuilder;
  final String emptyTitle;
  final String? emptySubtitle;
  final IconData emptyIcon;
  final Widget? header;

  @override
  State<OpsPagedList<T>> createState() => OpsPagedListState<T>();
}

class OpsPagedListState<T> extends State<OpsPagedList<T>> {
  final _items = <T>[];
  PageMeta? _meta;
  bool _loading = false;
  Object? _error;
  int _generation = 0;
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    _scroll.addListener(_onScroll);
    reload();
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  void _onScroll() {
    if (_scroll.position.pixels > _scroll.position.maxScrollExtent - 300) {
      _loadMore();
    }
  }

  Future<void> reload() async {
    final gen = ++_generation;
    setState(() {
      _items.clear();
      _meta = null;
      _error = null;
      _loading = true;
    });
    try {
      final page = await widget.fetch(1);
      if (!mounted || gen != _generation) return;
      setState(() {
        _items.addAll(page.items);
        _meta = page.meta;
      });
    } catch (e) {
      if (!mounted || gen != _generation) return;
      setState(() => _error = e);
    } finally {
      if (mounted && gen == _generation) setState(() => _loading = false);
    }
  }

  Future<void> _loadMore() async {
    final meta = _meta;
    if (_loading || meta == null || !meta.hasMore) return;
    final gen = _generation;
    setState(() => _loading = true);
    try {
      final page = await widget.fetch(meta.page + 1);
      if (!mounted || gen != _generation) return;
      setState(() {
        _items.addAll(page.items);
        _meta = page.meta;
      });
    } catch (e) {
      if (mounted) showOpsSnack(context, e.toString(), error: true);
    } finally {
      if (mounted && gen == _generation) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final header = widget.header;
    Widget body;
    if (_items.isEmpty && _loading) {
      body = const OpsListSkeleton();
    } else if (_items.isEmpty && _error != null) {
      body = ListView(
        children: [
          const SizedBox(height: 80),
          ErrorState(message: _error.toString(), onRetry: reload),
        ],
      );
    } else if (_items.isEmpty) {
      body = ListView(
        children: [
          const SizedBox(height: 80),
          EmptyState(
            title: widget.emptyTitle,
            subtitle: widget.emptySubtitle,
            icon: widget.emptyIcon,
          ),
        ],
      );
    } else {
      final total = _meta?.total;
      body = ListView.separated(
        controller: _scroll,
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
        itemCount: _items.length + 2,
        separatorBuilder: (_, _) => const SizedBox(height: 10),
        itemBuilder: (context, index) {
          if (index == 0) {
            return Text(
              total == null ? "" : "النتائج: $total",
              style: Theme.of(context).textTheme.bodySmall,
            );
          }
          if (index == _items.length + 1) {
            return SizedBox(
              height: 48,
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : null,
            );
          }
          return widget.itemBuilder(context, _items[index - 1]);
        },
      );
    }
    return Column(
      children: [
        ?header,
        Expanded(
          child: RefreshIndicator(onRefresh: reload, child: body),
        ),
      ],
    );
  }
}
